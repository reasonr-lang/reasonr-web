package web

import (
	"context"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
	"github.com/reasonr-lang/reasonr-engine/kind"
	"github.com/reasonr-lang/reasonr-engine/port/registry"

	"github.com/reasonr-lang/reasonr-web/driver/places"
)

// A binary that links the package has reasonrd test --driver web and
// reasonrd web install.
func init() {
	web := &Engine{}
	kind.RegisterDriver("web", web)
	kind.RegisterDriver("desktop", &Desktop{web: web})
	registry.RegisterCommand("web", webCommand)
}

// Engine is the --driver web driver of the reasonrd test command (port.TestDriver).
type Engine struct {
	place     string
	navigate  string
	direct    bool
	artifacts string
	headed    bool
	timeout   time.Duration
	browsers  []*browser
	// --record: the lessons' instructions (compiler plan 0045, T3).
	record, recordLang, recordVoice string
	rec                             *recorder
	// --tours: the tours played instead of the tests (compiler plan 0059, R6).
	tours bool
}

var _ kind.TestDriver = (*Engine)(nil)

func (e *Engine) Name() string { return "web" }

func (e *Engine) Flags(fl *flag.FlagSet) {
	fl.StringVar(&e.place, "place", "", "--driver web: steps go only through this place, for example Admin.AdminOrder:Order.Cancel")
	fl.BoolVar(&e.direct, "direct", false, "--driver web: open a place's screen by its address, not by walking to it from the app's start: quicker, no transition covered (compiler plan 0067)")
	fl.StringVar(&e.navigate, "navigate", "path", "--driver web: walk to a screen from the app's start (path) or open it by address (url, as --direct)")
	fl.StringVar(&e.artifacts, "artifacts", "", "--driver web: the directory of failure screenshots")
	fl.BoolVar(&e.headed, "headed", false, "--driver web: show the browser window")
	fl.DurationVar(&e.timeout, "timeout", 10*time.Second, "--driver web: waiting for a page element")
	fl.StringVar(&e.record, "record", "", "--driver web: write the lessons' instructions into this directory: a page with the steps' screenshots, a video with subtitles and a voice-over (ffmpeg; Piper with --record-voice)")
	fl.StringVar(&e.recordLang, "record-lang", "", "--record: the language of the instructions, one of the app's texts (the browser's and the steps' texts, ## [de] …); by default the model's")
	fl.BoolVar(&e.tours, "tours", false, "--driver web: play every tour of the model's apps instead of the tests: each step's text shows, its node lights, Next leads on (compiler plan 0059)")
	fl.StringVar(&e.recordVoice, "record-voice", "", "--record: the Piper voice of the language for the voice-over (an .onnx file; PIPER names the command)")
}

func (e *Engine) Model(ctx context.Context, m *reasonr.Model, model, url string, api kind.TestAPIFactory) (kind.TestRuns, error) {
	return e.model(m, model, url, api, url, "", "web")
}

// model runs the tests in a browser at page (the engine's url, or the
// desktop shell's in front of it), init the pages' first script.
func (e *Engine) model(m *reasonr.Model, model, url string, api kind.TestAPIFactory, page, init, platform string) (kind.TestRuns, error) {
	b, err := launch(page, e.timeout, e.headed)
	if err != nil {
		return kind.TestRuns{}, err
	}
	b.init = init
	b.tours = e.tours
	if e.record != "" {
		if e.rec == nil {
			e.rec = newRecorder(e.record, e.recordLang, e.recordVoice)
		}
		e.rec.model(m)
		b.video = filepath.Join(e.record, ".video")
		b.locale = e.recordLang
	}
	e.browsers = append(e.browsers, b)
	r := &places.Runner{
		URL: page, API: api, Model: model, Schema: m.Schema(), UI: m.UI(), Platform: platform,
		Place: e.place, Direct: e.direct || e.navigate == "url", Artifacts: e.artifacts,
		Timeout: e.timeout, Open: b.open,
	}
	if e.rec != nil {
		r.Done = e.rec.done
	}
	r.Start()
	if e.tours {
		tours := places.Tours{UI: m.UI(), Schema: m.Schema(), API: api, Open: b.open, Platform: "web", Training: true, Highlight: true,
			Timeout: e.timeout, Out: os.Stderr, Artifacts: e.artifacts}
		n, played := tours.Play(context.Background())
		if n > 0 {
			return kind.TestRuns{}, fmt.Errorf("%d problems in the tours", n)
		}
		fmt.Fprintf(os.Stderr, "%d tours played\n", played)
		return kind.TestRuns{New: r.NewRunDriver, Runs: r.Runs, Pick: func(context.Context, []kind.TestEntry) (int, error) { return -1, nil }}, nil
	}
	// The places no step went through: reasonrd test --coverage ui reports them.
	runs := kind.TestRuns{New: r.NewRunDriver, Runs: r.Runs, Uncovered: r.Uncovered, Reruns: r.Reruns}
	if e.rec != nil {
		runs.Pick = lessonsOnly()
	}
	return runs, nil
}

func (e *Engine) Close() {
	for _, b := range e.browsers {
		b.close()
	}
	e.browsers = nil
	if e.rec != nil {
		if err := e.rec.finish(); err != nil {
			fmt.Fprintln(os.Stderr, "reasonrd:", err)
		}
		_ = os.RemoveAll(filepath.Join(e.record, ".video"))
		e.rec = nil
	}
}

// webCommand is reasonrd web install [--with-deps]: the Playwright driver
// and Chromium (--with-deps — also the system libraries, Linux).
func webCommand(_ context.Context, args []string, _, stderr io.Writer) int {
	if len(args) == 0 || args[0] != "install" {
		fmt.Fprintln(stderr, "Usage: reasonrd web install [--with-deps]")
		return 2
	}
	fl := flag.NewFlagSet("reasonrd web install", flag.ContinueOnError)
	fl.SetOutput(stderr)
	deps := fl.Bool("with-deps", false, "also install the browser's system libraries (Linux, root rights needed)")
	if err := fl.Parse(args[1:]); err != nil {
		return 2
	}
	if err := Install(*deps); err != nil {
		fmt.Fprintf(stderr, "reasonrd: web install: %v\n", err)
		return 1
	}
	return 0
}
