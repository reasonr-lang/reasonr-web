package web

import (
	"context"
	"flag"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"sync"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
	"github.com/reasonr-lang/reasonr-engine/kind"

	"github.com/reasonr-lang/reasonr-web/desktop/shell"
)

// Desktop is the --driver desktop driver (compiler plan 0053, U5): the
// web driver through the desktop app's shell — its proxy in front of the
// engine, its bridge in the page — on the apps marked
// @platforms(…, desktop). The system's webview takes no remote control,
// so the browser stands for it; the notifications the page gives the
// desktop are recorded.
type Desktop struct {
	web     *Engine // its flags are the web driver's
	engines []*Engine
	servers []*http.Server
	mu      sync.Mutex
	notes   []shell.Note
}

var _ kind.TestDriver = (*Desktop)(nil)

func (d *Desktop) Name() string { return "desktop" }

// Flags: the web driver's (--place, --timeout, --headed, --artifacts).
func (d *Desktop) Flags(*flag.FlagSet) {}

func (d *Desktop) Model(ctx context.Context, m *reasonr.Model, model, engine string, api kind.TestAPIFactory) (kind.TestRuns, error) {
	u, err := url.Parse(engine)
	if err != nil {
		return kind.TestRuns{}, err
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return kind.TestRuns{}, err
	}
	srv := &http.Server{Handler: &shell.Shell{Engine: u, Desktop: d}}
	go func() { _ = srv.Serve(l) }()
	e := &Engine{place: d.web.place, navigate: d.web.navigate, artifacts: d.web.artifacts, headed: d.web.headed, timeout: d.web.timeout}
	d.mu.Lock()
	d.servers, d.engines = append(d.servers, srv), append(d.engines, e)
	d.mu.Unlock()
	return e.model(m, model, engine, api, fmt.Sprintf("http://%s", l.Addr()), shell.Bridge, "desktop")
}

func (d *Desktop) Close() {
	for _, e := range d.engines {
		e.Close()
	}
	for _, s := range d.servers {
		_ = s.Close()
	}
	d.engines, d.servers = nil, nil
}

// Notify and Badge are the shell's desktop: recorded.
func (d *Desktop) Notify(n shell.Note) error {
	d.mu.Lock()
	d.notes = append(d.notes, n)
	d.mu.Unlock()
	return nil
}

func (d *Desktop) Badge(int) error { return nil }
