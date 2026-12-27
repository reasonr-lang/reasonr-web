// Package web is the acceptance test driver through a browser (reasonrd
// test --driver web; RFC §27.3; RFC §22). A separate module: the core does
// not depend on Playwright. The steps' places are the places package's;
// this package is its page in Chromium.
package web

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"sync"
	"time"

	"github.com/mxschmitt/playwright-go"

	"github.com/reasonr-lang/reasonr-web/driver/places"
)

// Install installs the Playwright driver and Chromium; deps — the browser's
// system libraries too (Linux, root rights needed).
func Install(deps bool) error {
	return playwright.Install(&playwright.RunOptions{Browsers: []string{"chromium"}, WithDeps: deps})
}

// browser is a Chromium the pages of a runner open in.
type browser struct {
	url     string
	timeout time.Duration
	pw      *playwright.Playwright
	b       playwright.Browser
	// video: the pages record their videos here (--record); locale is the
	// browser's language ("" — its own).
	video  string
	locale string
	// init runs in each page before the app's scripts: the desktop shell's
	// bridge under --driver desktop.
	init string
	// tours: the pages start the tours of a first visit and of a flag by
	// themselves (--tours); otherwise a test's page does not.
	tours bool
}

func launch(url string, timeout time.Duration, headed bool) (*browser, error) {
	pw, err := playwright.Run(&playwright.RunOptions{Verbose: false})
	if err != nil {
		return nil, noStand{fmt.Errorf("playwright: %w (reasonrd web install)", err)}
	}
	b, err := pw.Chromium.Launch(playwright.BrowserTypeLaunchOptions{Headless: playwright.Bool(!headed)})
	if err != nil {
		_ = pw.Stop()
		return nil, noStand{fmt.Errorf("chromium: %w (reasonrd web install)", err)}
	}
	return &browser{url: url, timeout: timeout, pw: pw, b: b}, nil
}

// noStand is an error of a browser that is not there: the engine reports
// the tests as not run in the browser instead of failing the run (compiler
// plan 0068).
type noStand struct{ err error }

func (e noStand) Error() string { return e.err.Error() }
func (e noStand) Unwrap() error { return e.err }
func (noStand) NoStand() bool   { return true }

func (b *browser) close() {
	_ = b.b.Close()
	_ = b.pw.Stop()
}

// open is a new browser context signed in as s, and its page.
func (b *browser) open(_ context.Context, s places.Session) (places.Page, error) {
	// Reduced motion: dialogs open without an animation, so a click lands
	// on the button and not where it was in the first frame. The zone is
	// UTC, as the other drivers' callers: the browser sends its zone, the
	// reports' days follow it (compiler plan 0047), and a test reads the
	// same days on every machine.
	opt := playwright.BrowserNewContextOptions{BaseURL: playwright.String(b.url), ReducedMotion: playwright.ReducedMotionReduce,
		TimezoneId: playwright.String("UTC")}
	if b.video != "" {
		opt.RecordVideo = &playwright.RecordVideo{Dir: playwright.String(b.video), Size: &playwright.Size{Width: 1280, Height: 720}}
		opt.Viewport = &playwright.Size{Width: 1280, Height: 720}
	}
	if b.locale != "" {
		opt.Locale = playwright.String(b.locale)
	}
	bctx, err := b.b.NewContext(opt)
	if err != nil {
		return nil, err
	}
	session, _ := json.Marshal(s)
	if err := bctx.AddInitScript(playwright.Script{Content: playwright.String(
		"sessionStorage.setItem('reasonr.session', " + strconv.Quote(string(session)) + ");" +
			"window.__reasonr = { inputs: {}, driven: true, tours: " + strconv.FormatBool(b.tours) + " };" + b.init)}); err != nil {
		bctx.Close()
		return nil, err
	}
	page, err := bctx.NewPage()
	if err != nil {
		bctx.Close()
		return nil, err
	}
	page.SetDefaultTimeout(float64(b.timeout.Milliseconds()))
	p := &page_{ctx: bctx, page: page}
	page.On("pageerror", func(e error) {
		p.mu.Lock()
		p.thrown = append(p.thrown, e.Error())
		p.mu.Unlock()
	})
	return p, nil
}

// page_ is a browser page (places.Page).
type page_ struct {
	ctx    playwright.BrowserContext
	page   playwright.Page
	mu     sync.Mutex
	thrown []string
	after  []func() // run once the page is closed (its video written)
}

// afterClose runs f once the page is closed.
func (p *page_) afterClose(f func()) { p.after = append(p.after, f) }

var _ places.Page = (*page_)(nil)

func sel(label string) string {
	b, _ := json.Marshal(label)
	return "[data-rr=" + string(b) + "]"
}

// selOf is a location's CSS selector: its label, or a holder of it
// (data-rr-holds, compiler plan 0067), the values passed, shown only.
func selOf(l places.Loc) string {
	s := sel(l.Label)
	if l.Holds != "" {
		b, _ := json.Marshal(l.Holds)
		s = "[data-rr-holds~=" + string(b) + "]"
	}
	if l.Values != "" {
		b, _ := json.Marshal(l.Values)
		s += "[data-rr-values=" + string(b) + "]"
	} else if l.Bare {
		s += ":not([data-rr-values])"
	}
	if l.Visible {
		s += ":visible"
	}
	return s
}

// all is every element of l.
func (p *page_) all(l places.Loc) playwright.Locator {
	if l.Within == nil {
		return p.page.Locator(selOf(l))
	}
	return p.loc(*l.Within).Locator(selOf(l))
}

// loc is the element of l: the first, or the last.
func (p *page_) loc(l places.Loc) playwright.Locator {
	if l.Last {
		return p.all(l).Last()
	}
	return p.all(l).First()
}

func (p *page_) Goto(path string) error {
	_, err := p.page.Goto(path)
	return err
}

type response struct{ r playwright.Response }

func (r response) Status() int           { return r.r.Status() }
func (r response) Body() ([]byte, error) { return r.r.Body() }

func (p *page_) Expect(match func(method, url string) bool, act func() error) (places.Response, error) {
	r, err := p.page.ExpectResponse(func(r playwright.Response) bool {
		return match(r.Request().Method(), r.URL())
	}, act)
	if err != nil {
		return nil, err
	}
	return response{r}, nil
}

func (p *page_) WaitFor(timeout time.Duration, attached bool, locs ...places.Loc) (int, error) {
	var any_ playwright.Locator
	for i, l := range locs {
		if i == 0 {
			any_ = p.all(l)
		} else {
			any_ = any_.Or(p.all(l))
		}
	}
	opt := playwright.LocatorWaitForOptions{}
	if attached {
		opt.State = playwright.WaitForSelectorStateAttached
	}
	if timeout > 0 {
		opt.Timeout = playwright.Float(float64(timeout.Milliseconds()))
	}
	if err := any_.First().WaitFor(opt); err != nil {
		return -1, err
	}
	for i, l := range locs {
		if p.Count(l) > 0 {
			return i, nil
		}
	}
	return len(locs) - 1, nil
}

func (p *page_) Count(l places.Loc) int {
	n, _ := p.all(l).Count()
	return n
}

func (p *page_) Visible(l places.Loc) bool {
	v, _ := p.loc(l).IsVisible()
	return v
}

func (p *page_) Click(l places.Loc) error { return p.loc(l).Click() }

// Type types text into the location's input: the element itself when it
// is one (a textarea a primitive labels), else the first inside it.
func (p *page_) Type(l places.Loc, text string) error {
	el := p.loc(l)
	tag, err := el.Evaluate("(e) => e.tagName", nil)
	if err == nil && (tag == "INPUT" || tag == "TEXTAREA") {
		return el.Fill(text)
	}
	return el.Locator("input, textarea").First().Fill(text)
}

// Text is the text the location's element shows (a tour's step).
func (p *page_) Text(l places.Loc) (string, error) {
	return p.loc(l).TextContent(playwright.LocatorTextContentOptions{Timeout: playwright.Float(500)})
}

// Enabled reports whether the location's button may be pressed.
func (p *page_) Enabled(l places.Loc) bool {
	ok, err := p.loc(l).IsEnabled(playwright.LocatorIsEnabledOptions{Timeout: playwright.Float(500)})
	return err == nil && ok
}

// Signal tells the app a place's command ran: the event the tours' player
// waits for (compiler plan 0059).
func (p *page_) Signal(app, screen string, node int) error {
	_, err := p.page.Evaluate(`(d) => dispatchEvent(new CustomEvent("reasonr:command", { detail: d }))`,
		map[string]any{"app": app, "screen": screen, "node": node})
	return err
}

var _ places.TourPage = (*page_)(nil)

func (p *page_) Value(l places.Loc) (string, error) {
	return p.loc(l).GetAttribute("data-rr-value")
}

func (p *page_) Labels(prefix string) ([]string, error) {
	v, err := p.page.Evaluate(`(p) => [...document.querySelectorAll('[data-rr^="' + p + '"]')].map((e) => e.getAttribute("data-rr"))`, prefix)
	if err != nil {
		return nil, err
	}
	var out []string
	if list, ok := v.([]any); ok {
		for _, x := range list {
			out = append(out, fmt.Sprint(x))
		}
	}
	return out, nil
}

func (p *page_) SetIDs(ids []string) error {
	_, err := p.page.Evaluate(`ids => { window.__reasonr = window.__reasonr || { inputs: {} }; window.__reasonr.ids = ids; }`, ids)
	return err
}

// SetZone holds for the page's next documents too: it is set before the
// screen opens, and every document starts its hooks anew.
func (p *page_) SetZone(zone string) error {
	q, _ := json.Marshal(zone)
	if err := p.page.AddInitScript(playwright.Script{Content: playwright.String("window.__reasonr.zone = " + string(q) + ";")}); err != nil {
		return err
	}
	_, err := p.page.Evaluate(`z => { window.__reasonr = window.__reasonr || { inputs: {} }; window.__reasonr.zone = z; }`, zone)
	return err
}

func (p *page_) SetTarget(target any) error {
	_, err := p.page.Evaluate(`t => { window.__reasonr = window.__reasonr || { inputs: {} }; window.__reasonr.target = t; }`, target)
	return err
}

func (p *page_) HasInput(label string) (bool, error) {
	v, err := p.page.Evaluate(`l => !!(window.__reasonr && window.__reasonr.inputs[l])`, label)
	return v == true, err
}

func (p *page_) SetInput(label string, v any) error {
	_, err := p.page.Evaluate(`([l, v]) => window.__reasonr.inputs[l](v)`, []any{label, v})
	return err
}

func (p *page_) Receipts() ([]string, bool, error) {
	v, err := p.page.Evaluate(`() => Array.isArray(window.__reasonr && window.__reasonr.receipts)
		? window.__reasonr.receipts.map(r => r.kind + ":" + r.name) : null`)
	if err != nil {
		return nil, false, err
	}
	list, ok := v.([]any)
	if !ok {
		return nil, false, nil
	}
	out := []string{}
	for _, x := range list {
		out = append(out, fmt.Sprint(x))
	}
	return out, true, nil
}

func (p *page_) Thrown() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]string(nil), p.thrown...)
}

func (p *page_) Screenshot(file string) error {
	_, err := p.page.Screenshot(playwright.PageScreenshotOptions{Path: playwright.String(file)})
	return err
}

func (p *page_) Close() {
	_ = p.ctx.Close()
	for _, f := range p.after {
		f()
	}
}
