// Command reasonr-desktop is a ReasonR app as a desktop app (compiler plan
// 0053, U5): the engine's web runtime in a window of its own on Wails v3,
// over the system's webview — the system's notifications with actions,
// the unread count on the tray and the dock, the app's links opening its
// screens, files dropped into FileInput, the screens last read offline,
// signed updates from the deployment's release channel.
//
//	reasonr-desktop --engine https://app.fareline.example --app Office
//	reasonr-desktop sign --key release.key --version 1.2.3 --url … artifact…
package main

import (
	"context"
	"crypto/ed25519"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/services/dock"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/endpoint"

	"github.com/reasonr-lang/reasonr-web/desktop/shell"
)

// Config is the app a build opens (desktop.json beside the binary or the
// flags): the engine, the app, its name, the release channel's manifest
// and the release key's public half.
type Config struct {
	Engine    string `json:"engine"`
	App       string `json:"app"`
	Title     string `json:"title"`
	Feed      string `json:"feed,omitempty"`
	PublicKey string `json:"publicKey,omitempty"` // Ed25519, base64
	Version   string `json:"version,omitempty"`
}

//go:embed desktop.json
var embedded []byte

func main() {
	if len(os.Args) > 1 && os.Args[1] == "sign" {
		os.Exit(sign(os.Args[2:]))
	}
	var cfg Config
	_ = json.Unmarshal(embedded, &cfg)
	flag.StringVar(&cfg.Engine, "engine", cfg.Engine, "the engine's address")
	flag.StringVar(&cfg.App, "app", cfg.App, "the app")
	flag.StringVar(&cfg.Title, "title", cfg.Title, "the window's title")
	flag.Parse()
	engine, err := url.Parse(cfg.Engine)
	if err != nil || engine.Host == "" || cfg.App == "" {
		log.Fatal("reasonr-desktop: --engine https://… and --app are needed")
	}
	cache, _ := os.UserCacheDir()
	note := notifications.New()
	badge := dock.New()
	var win *application.WebviewWindow
	var tray *application.SystemTray
	d := &desktop{note: note, badge: badge, tray: func() *application.SystemTray { return tray }}
	sh := &shell.Shell{Engine: engine, App: cfg.App, Desktop: d, Cache: filepath.Join(cache, "reasonr-desktop", cfg.App)}
	if os.Getenv("REASONR_DESKTOP_LOG") != "" {
		sh.Log = func(method, path string) { log.Printf("%s %s", method, path) }
	}
	app := application.New(application.Options{
		Name:     cfg.Title,
		Assets:   application.AssetOptions{Handler: sh},
		Services: []application.Service{application.NewService(note), application.NewService(badge)},
		Mac:      application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: false},
	})
	win = app.Window.NewWithOptions(application.WebviewWindowOptions{Title: cfg.Title, URL: sh.Start(), JS: shell.Bridge, Width: 1280, Height: 820})
	open := func(link string) {
		if link != "" {
			win.SetURL(link)
		}
		win.Show()
		win.Focus()
	}
	sh.Offline = func(off bool) {
		if off {
			win.SetTitle(cfg.Title + " — offline: the screens last read")
		} else {
			win.SetTitle(cfg.Title)
		}
	}
	tray = app.SystemTray.New()
	tray.SetTooltip(cfg.Title)
	menu := app.NewMenu()
	menu.Add("Open " + cfg.Title).OnClick(func(*application.Context) { open("") })
	menu.Add("Quit").OnClick(func(*application.Context) { app.Quit() })
	tray.SetMenu(menu)
	// A notification's click or action opens its place in the app.
	note.OnNotificationResponse(func(r notifications.NotificationResult) {
		if r.Error != nil {
			return
		}
		link, _ := r.Response.UserInfo["link"].(string)
		if a := r.Response.ActionIdentifier; a != "" && a != "DEFAULT_ACTION" && a[0] == '/' {
			link = a
		}
		open(link)
	})
	// The app's links (reasonr-office://Dispatch.Job?jobId=…) open its screens.
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) {
		to := sh.DeepLink(e.Context().URL())
		if sh.Log != nil {
			sh.Log("LINK", e.Context().URL()+" → "+to)
		}
		if to != "" {
			open(to)
		}
	})
	// REASONR_DESKTOP_SELFTEST=badge sets the badge once started and logs
	// what the dock holds and whether notifications are allowed: the
	// prototype's checks without asking the person anything.
	if os.Getenv("REASONR_DESKTOP_SELFTEST") == "badge" {
		app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
			go func() {
				time.Sleep(2 * time.Second)
				err := d.Badge(3)
				got := badge.GetBadge()
				allowed, aerr := note.CheckNotificationAuthorization()
				label := "<none>"
				if got != nil {
					label = *got
				}
				log.Printf("SELFTEST badge err=%v dock=%q notifications allowed=%v err=%v", err, label, allowed, aerr)
			}()
		})
	}
	if cfg.Feed != "" {
		if err := startUpdates(app, cfg); err != nil {
			log.Printf("reasonr-desktop: updates: %v", err)
		}
	}
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

// desktop shows the page's notifications and its unread count.
type desktop struct {
	note  *notifications.NotificationService
	badge *dock.DockService
	tray  func() *application.SystemTray
	seq   int
}

func (d *desktop) Notify(n shell.Note) error {
	d.seq++
	opts := notifications.NotificationOptions{ID: fmt.Sprintf("n%d-%d", time.Now().UnixNano(), d.seq), Title: n.Title, Body: n.Body,
		Data: map[string]any{"link": n.Link}}
	if len(n.Actions) == 0 {
		return d.note.SendNotification(opts)
	}
	cat := notifications.NotificationCategory{ID: "reasonr-actions"}
	for _, a := range n.Actions {
		cat.Actions = append(cat.Actions, notifications.NotificationAction{ID: a.ID, Title: a.Label})
	}
	if err := d.note.RegisterNotificationCategory(cat); err != nil {
		return err
	}
	opts.CategoryID = cat.ID
	return d.note.SendNotificationWithActions(opts)
}

func (d *desktop) Badge(count int) error {
	label := ""
	if count > 0 {
		label = fmt.Sprint(count)
	}
	if t := d.tray(); t != nil {
		t.SetLabel(label)
	}
	if label == "" {
		return d.badge.RemoveBadge()
	}
	return d.badge.SetBadge(label)
}

// startUpdates checks the release channel every six hours; a release
// installs only with the release key's signature.
func startUpdates(app *application.App, cfg Config) error {
	key, err := base64.StdEncoding.DecodeString(cfg.PublicKey)
	if err != nil || len(key) != ed25519.PublicKeySize {
		return fmt.Errorf("publicKey: an Ed25519 public key in base64")
	}
	p, err := endpoint.New(endpoint.Config{URL: cfg.Feed})
	if err != nil {
		return err
	}
	if err := app.Updater.Init(updater.Config{CurrentVersion: cfg.Version, Providers: []updater.Provider{p}, PublicKey: key, CheckInterval: 6 * time.Hour}); err != nil {
		return err
	}
	go func() { _, _ = app.Updater.Check(context.Background()) }()
	return nil
}

// sign writes a release channel's manifest: reasonr-desktop sign --key
// release.key (an Ed25519 seed in base64) --version v --url-base https://…/
// --channel stable platform/arch=artifact….
func sign(args []string) int {
	fl := flag.NewFlagSet("sign", flag.ContinueOnError)
	keyFile := fl.String("key", "", "the release key: an Ed25519 seed in base64")
	version := fl.String("version", "", "the release's version: 1.2.3")
	base := fl.String("url-base", "", "where the artifacts are downloaded from")
	channel := fl.String("channel", "stable", "the release channel")
	newKey := fl.Bool("new-key", false, "make a release key: the seed and the public key")
	if err := fl.Parse(args); err != nil {
		return 2
	}
	if *newKey {
		pub, priv, _ := ed25519.GenerateKey(nil)
		fmt.Printf("seed:      %s\npublicKey: %s\n", base64.StdEncoding.EncodeToString(priv.Seed()), base64.StdEncoding.EncodeToString(pub))
		return 0
	}
	raw, err := os.ReadFile(*keyFile)
	seed, err2 := base64.StdEncoding.DecodeString(string(trim(raw)))
	if err != nil || err2 != nil || len(seed) != ed25519.SeedSize || *version == "" {
		fmt.Fprintln(os.Stderr, "reasonr-desktop sign: --key (an Ed25519 seed in base64), --version and platform/arch=artifact…")
		return 2
	}
	var arts []shell.Artifact
	for _, a := range fl.Args() {
		pa, file, ok := cut(a, "=")
		if !ok {
			fmt.Fprintf(os.Stderr, "reasonr-desktop sign: %s: platform/arch=artifact\n", a)
			return 2
		}
		plat, arch, _ := cut(pa, "/")
		arts = append(arts, shell.Artifact{Path: file, URL: *base + filepath.Base(file), Platform: plat, Arch: arch})
	}
	out, err := shell.Release(*version, *channel, arts, ed25519.NewKeyFromSeed(seed), time.Now())
	if err != nil {
		fmt.Fprintln(os.Stderr, "reasonr-desktop sign:", err)
		return 1
	}
	fmt.Println(string(out))
	return 0
}

func trim(b []byte) []byte {
	for len(b) > 0 && (b[len(b)-1] == '\n' || b[len(b)-1] == '\r' || b[len(b)-1] == ' ') {
		b = b[:len(b)-1]
	}
	return b
}

func cut(s, sep string) (string, string, bool) {
	for i := 0; i+len(sep) <= len(s); i++ {
		if s[i:i+len(sep)] == sep {
			return s[:i], s[i+len(sep):], true
		}
	}
	return s, "", false
}
