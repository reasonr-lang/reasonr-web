// Package shell is the desktop app's core without its window (compiler
// plan 0053, U5): the engine's UI behind the shell's own origin — a
// reverse proxy, so the page and the shell talk on one origin — the
// bridge the web runtime calls (/_desktop/notify, /_desktop/badge), the
// screens last read kept for reading offline (never commands), and the
// deep links.
package shell

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Note is a notification the page asks the desktop to show.
type Note struct {
	Title string `json:"title"`
	Body  string `json:"body,omitempty"`
	Link  string `json:"link,omitempty"`
	// Actions are the notification's buttons: an id and a label; the id is
	// the place in the app the action opens, or "" to only open the app.
	Actions []Action `json:"actions,omitempty"`
}

// Action is a notification's button.
type Action struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// Desktop is what the shell's window does for the page.
type Desktop interface {
	Notify(n Note) error
	Badge(count int) error
}

// Shell serves the window.
type Shell struct {
	Engine  *url.URL // the engine's address
	App     string   // the app the window opens
	Desktop Desktop
	// Cache is the directory of the screens last read; "" — none.
	Cache string
	// Offline is called when the engine stops or starts answering.
	Offline func(offline bool)
	// Log, when set, hears of every request the window makes.
	Log func(method, path string)

	once    sync.Once
	proxy   *httputil.ReverseProxy
	mu      sync.Mutex
	offline bool
}

// Start is the window's first address: the app's menu.
func (s *Shell) Start() string { return "/ui/" + s.App + "/" }

// Bridge is the script the window runs before the page's: the desktop
// the web runtime calls (window.reasonrDesktop).
const Bridge = `window.reasonrDesktop = {
  notify: (n) => fetch("/_desktop/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(n) }).then(() => {}),
  badge: (count) => fetch("/_desktop/badge?count=" + encodeURIComponent(count), { method: "POST" }).then(() => {}),
};`

func (s *Shell) init() {
	s.once.Do(func() {
		s.proxy = httputil.NewSingleHostReverseProxy(s.Engine)
		director := s.proxy.Director
		s.proxy.Director = func(r *http.Request) {
			director(r)
			r.Host = s.Engine.Host
		}
		s.proxy.FlushInterval = -1 // live screens' streams as they come
	})
}

// ServeHTTP proxies the page's requests to the engine; the bridge's
// paths are the shell's own.
func (s *Shell) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.init()
	if s.Log != nil {
		s.Log(r.Method, r.URL.RequestURI())
	}
	switch r.URL.Path {
	case "/_desktop/notify":
		var n Note
		if r.Method != http.MethodPost || json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&n) != nil || n.Title == "" {
			http.Error(w, "a notification: POST {title, body, link, actions}", http.StatusBadRequest)
			return
		}
		if err := s.Desktop.Notify(n); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	case "/_desktop/badge":
		count, err := strconv.Atoi(r.URL.Query().Get("count"))
		if r.Method != http.MethodPost || err != nil || count < 0 {
			http.Error(w, "the badge: POST ?count=n", http.StatusBadRequest)
			return
		}
		if err := s.Desktop.Badge(count); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	case "/":
		http.Redirect(w, r, s.Start(), http.StatusFound)
		return
	}
	if s.cacheable(r) {
		s.cached(w, r)
		return
	}
	s.proxy.ServeHTTP(w, r)
}

// cacheable: the app's descriptions and screen data a user read — GET
// /app/{App}… — are kept for reading offline; the commands never.
func (s *Shell) cacheable(r *http.Request) bool {
	return s.Cache != "" && r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/app/") && !strings.HasPrefix(r.URL.Path, "/app/_")
}

// cached proxies a read, keeps its answer, and gives the kept one, marked
// stale (X-Reasonr-Stale), when the engine cannot be reached.
func (s *Shell) cached(w http.ResponseWriter, r *http.Request) {
	file := s.cacheFile(r)
	rec := &recorder{header: http.Header{}}
	s.proxy.ServeHTTP(rec, r)
	if rec.status == http.StatusBadGateway {
		data, err := os.ReadFile(file)
		if err == nil {
			s.setOffline(true)
			var kept struct {
				Type string `json:"type"`
				Body []byte `json:"body"`
				At   time.Time
			}
			if json.Unmarshal(data, &kept) == nil {
				w.Header().Set("Content-Type", kept.Type)
				w.Header().Set("X-Reasonr-Stale", kept.At.UTC().Format(time.RFC3339))
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write(kept.Body)
				return
			}
		}
	} else {
		s.setOffline(false)
	}
	if rec.status == http.StatusOK {
		data, _ := json.Marshal(map[string]any{"type": rec.header.Get("Content-Type"), "body": rec.body.Bytes(), "At": time.Now()})
		_ = os.MkdirAll(filepath.Dir(file), 0o700)
		_ = os.WriteFile(file, data, 0o600)
	}
	for k, v := range rec.header {
		w.Header()[k] = v
	}
	w.WriteHeader(rec.status)
	_, _ = w.Write(rec.body.Bytes())
}

// cacheFile is a read's file: by the user (the credentials' hash, so a
// person reads only what they read) and the address.
func (s *Shell) cacheFile(r *http.Request) string {
	who := r.Header.Get("Authorization")
	for _, c := range r.Cookies() {
		who += ";" + c.Name + "=" + c.Value
	}
	h := sha256.Sum256([]byte(who))
	u := sha256.Sum256([]byte(r.URL.RequestURI() + "\x00" + r.Header.Get("Accept-Language")))
	return filepath.Join(s.Cache, hex.EncodeToString(h[:8]), hex.EncodeToString(u[:12])+".json")
}

func (s *Shell) setOffline(off bool) {
	s.mu.Lock()
	changed := s.offline != off
	s.offline = off
	s.mu.Unlock()
	if changed && s.Offline != nil {
		s.Offline(off)
	}
}

type recorder struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (r *recorder) Header() http.Header { return r.header }
func (r *recorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	return r.body.Write(b)
}
func (r *recorder) WriteHeader(code int) {
	if r.status == 0 {
		r.status = code
	}
}

// DeepLink is the window's address for a link the system opens the app
// with: <scheme>://<Screen>?<parameters> (reasonr-office://Dispatch.Job?
// jobId=…) is the app's screen; an https link to the engine's /ui/ its
// path; anything else is not the app's ("").
func (s *Shell) DeepLink(link string) string {
	u, err := url.Parse(link)
	if err != nil {
		return ""
	}
	if u.Scheme == "https" || u.Scheme == "http" {
		if u.Host != s.Engine.Host || !strings.HasPrefix(u.Path, "/ui/") {
			return ""
		}
		return u.RequestURI()
	}
	screen := u.Host + strings.TrimSuffix(u.Path, "/")
	if screen == "" {
		return s.Start()
	}
	for _, r := range screen {
		if !(r == '.' || r == '_' || r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z') {
			return ""
		}
	}
	out := s.Start() + screen
	if u.RawQuery != "" {
		out += "?" + u.Query().Encode()
	}
	return out
}
