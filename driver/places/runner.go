// Package places runs acceptance test steps through the UI places of a
// model's apps (RFC §27.3; RFC §22), whatever shows them: the web driver's
// browser, the mobile driver's phone. A platform gives a Page; the choice
// of the place, the screen's parameters, the row, the inputs, the submit
// and the check of the engine's answer are here, once.
//
// given, time offset, the commands of external systems and fakes go
// through the server's test API (port.TestAPI, the same ephemeral tenant).
// A command in when goes through a UI place: signing in as the caller, a
// screen with parameters from the step's arguments, a list row, a form
// dialog, inputs, submit; the step's errors and notifications are taken
// from the place's API response and compared with the shown ones. A query
// in then goes through the query's place: the value of the result:… label.
//
// One command can be called from several places (RFC §22.10): the test
// runs k times, k being the largest number of applicable places of one
// step; in the i-th run a step takes the i-th place (cyclically).
package places

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
	"github.com/reasonr-lang/reasonr-engine/kind"
)

// Runner is the places of one model on a reasonrd --test server, on a
// platform.
type Runner struct {
	URL    string // the server address
	API    kind.TestAPIFactory
	Model  string          // base or the name of a tenant extension
	Schema *reasonr.Schema // the model schema (as on the server)
	UI     *reasonr.UI     // the model's interface program
	// Platform is the apps' platform the steps go through: "web" takes
	// every app (a mobile app runs in the web runtime too), web apps
	// first; "mobile" only the apps for phones and "desktop" only the
	// desktop apps (compiler plan 0053, U5), a caller with none acting
	// through the API.
	Platform string
	// Place: run the steps only through this place (--place).
	Place string
	// Navigate: go to a screen from the menu (--navigate path), not by address.
	Navigate bool
	// Artifacts is the directory of failure screenshots; "" — no screenshots.
	Artifacts string
	Timeout   time.Duration // waiting for an element; 0 — 10 s
	// Open signs a page in.
	Open func(ctx context.Context, s Session) (Page, error)
	// Done, when set, sees each step done through a place, on its page
	// before the page closes (the instructions' recorder); ctx is the
	// step's (reasonr.StepOf), who the caller's label.
	Done func(ctx context.Context, page Page, place, who string)

	mu      sync.Mutex
	used    map[string]bool
	systems map[string]bool // the roles of the model's external systems
	shots   int
}

// Start prepares the runner.
func (r *Runner) Start() {
	if r.Timeout == 0 {
		r.Timeout = 10 * time.Second
	}
	r.used = map[string]bool{}
	r.systems = map[string]bool{}
	for i := range r.Schema.Types {
		if t := &r.Schema.Types[i]; t.Kind == reasonr.TypeExternal && t.Role != "" {
			r.systems[t.Role] = true
		}
	}
}

// NewRunDriver is the driver of the run run (port.TestRuns.New).
func (r *Runner) NewRunDriver(ctx context.Context, run int) (reasonr.Driver, func(), error) {
	h, err := r.API(ctx)
	if err != nil {
		return nil, nil, err
	}
	d := &Driver{r: r, h: h, run: run}
	return d, func() { _ = h.Close(context.WithoutCancel(ctx)) }, nil
}

// Runs is the number of runs of a test: the largest number of places of a
// step in the first run (port.TestRuns.Runs).
func (r *Runner) Runs(d reasonr.Driver) int { return max(1, d.(*Driver).places) }

// Uncovered gives the app places no step went through (--coverage ui);
// the apps of a module the model requires are left out, its own tests
// cover them, and so are the apps of another platform.
func (r *Runner) Uncovered() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []string
	for i := range r.UI.Apps {
		a := &r.UI.Apps[i]
		if a.Module != "" || !r.on(a) {
			continue
		}
		for _, p := range a.Places {
			if !r.used[p.Name] {
				out = append(out, p.Name)
			}
		}
	}
	sort.Strings(out)
	return out
}

// on reports whether the runner's platform runs the app.
func (r *Runner) on(a *reasonr.UIApp) bool {
	return r.Platform == "web" || r.Platform == "" || slices.Contains(a.Platforms, r.Platform)
}

func (r *Runner) use(place string) {
	r.mu.Lock()
	r.used[place] = true
	r.mu.Unlock()
}

// Driver is the driver of one test run.
type Driver struct {
	r       *Runner
	h       kind.TestAPI
	run     int
	section reasonr.Section
	places  int // the largest number of applicable places of a step
}

var (
	_ reasonr.Driver        = (*Driver)(nil)
	_ reasonr.SectionDriver = (*Driver)(nil)
	_ reasonr.FeatureDriver = (*Driver)(nil)
)

// EnableFeature switches a test feature flag on through the test API (reasonr.FeatureDriver).
func (d *Driver) EnableFeature(ctx context.Context, name string) error {
	return d.h.EnableFeature(ctx, name)
}

// Section is the section of the next step (reasonr.SectionDriver).
func (d *Driver) Section(s reasonr.Section) { d.section = s }

// Now is the scenario clock of the API driver beneath (reasonr.ClockDriver).
func (d *Driver) Now() time.Time { return d.h.Now() }

func (d *Driver) Advance(ctx context.Context, dur time.Duration) (*reasonr.Step, error) {
	return d.h.Advance(ctx, dur)
}

func (d *Driver) NewID(ctx context.Context, a *reasonr.Arena, t reasonr.TypeRef) (reasonr.Value, error) {
	return d.h.NewID(ctx, a, t)
}

// system reports whether the caller is an external system: its answers go
// through the test API. So does a role no app admits — a service that calls
// the model itself (an integration copying a CRM, a robot): no person has a
// place to act as it.
func (d *Driver) system(c reasonr.Caller) bool {
	if c.Subject.Kind != reasonr.KindNone || len(c.Roles) == 0 {
		return false
	}
	for _, role := range c.Roles {
		if d.r.systems[role] {
			return true
		}
	}
	for i := range d.r.UI.Apps {
		if d.enters(&d.r.UI.Apps[i], c) {
			return false
		}
	}
	return true
}

// elsewhere reports whether the step is not the phone's: on a phone, the
// caller's apps for phones have no place of the method (a dispatcher of a
// web app, a rider's account in the Business app on the web), so the step
// goes through the API, and the web driver goes through its place.
func (d *Driver) elsewhere(c reasonr.Caller, ti *reasonr.TypeInfo, method int, command bool) bool {
	if d.r.Platform == "web" || d.r.Platform == "" {
		return false
	}
	mi := &ti.Methods[method]
	for i := range d.r.UI.Apps {
		a := &d.r.UI.Apps[i]
		if !d.r.on(a) || !d.enters(a, c) {
			continue
		}
		for _, p := range a.Places {
			if p.Type == ti.Name && p.Method == mi.Name && p.Command == command {
				return false
			}
		}
		if !command && d.searchedIn(a, ti.Name, mi.Name) {
			return false
		}
	}
	return true
}

func (d *Driver) Command(ctx context.Context, call reasonr.CommandCall) (*reasonr.Step, error) {
	ti := d.r.Schema.Type(call.Entity)
	if d.section == reasonr.Given || ti.Kind == reasonr.TypeExternal || d.system(call.Caller) || d.elsewhere(call.Caller, ti, int(call.Command), true) {
		return d.h.Command(ctx, call)
	}
	return d.ui(ctx, ti, &ti.Methods[call.Command], true, call.Caller, call.Arena, call.ID, call.Args,
		func() (*reasonr.Step, error) { return d.h.Command(ctx, call) })
}

// Hold stops the when command after its prepare (reasonr.HoldDriver, RFC
// §27.1, meanwhile): it goes through the API, as a given step — the race
// is between the server's checks and its unit of work, which no page
// changes; meanwhile's steps run as given steps, the then checks through
// the UI.
func (d *Driver) Hold(ctx context.Context, call reasonr.CommandCall) (reasonr.Held, error) {
	hd, ok := d.h.(reasonr.HoldDriver)
	if !ok {
		return nil, fmt.Errorf("the test API cannot stop a command after its prepare")
	}
	return hd.Hold(ctx, call)
}

func (d *Driver) Query(ctx context.Context, call reasonr.QueryCall) (*reasonr.Step, error) {
	ti := d.r.Schema.Type(call.Type)
	if d.section == reasonr.Given || d.system(call.Caller) || d.elsewhere(call.Caller, ti, int(call.Query), false) {
		return d.h.Query(ctx, call)
	}
	return d.ui(ctx, ti, &ti.Methods[call.Query], false, call.Caller, call.Arena, reasonr.None, call.Args,
		func() (*reasonr.Step, error) { return d.h.Query(ctx, call) })
}

// ui runs a step through an applicable place: the i-th in the i-th run, and
// if it is hidden in the current state — the next ones. api runs it through
// the API.
func (d *Driver) ui(ctx context.Context, ti *reasonr.TypeInfo, mi *reasonr.MethodInfo, command bool,
	caller reasonr.Caller, a *reasonr.Arena, id reasonr.Value, args reasonr.Record, api func() (*reasonr.Step, error)) (*reasonr.Step, error) {
	s, err := d.newStep(a, ti, mi, caller, id, args)
	if err != nil {
		return nil, err
	}
	s.api = api
	cands := d.candidates(s, command)
	// A picker's search is the data of an input, not a screen: when no
	// place of the caller reaches it (an input on a record's screen the
	// step does not name, a desk the caller does not see), the step runs
	// through the API, as a given step does; so does a query no app shows
	// to anyone (the API's alone).
	viaAPI := func() (*reasonr.Step, error) {
		return d.h.Query(ctx, reasonr.QueryCall{Type: ti.Ref, Query: mi.Ref, Args: args, Arena: a, Caller: caller})
	}
	if len(cands) == 0 {
		if !command && (d.picked(s) || !d.shown(s)) {
			return viaAPI()
		}
		// A command only a primitive calls — a board's move, a presence
		// beacon — has no place a person clicks: the API runs it.
		if command && d.r.calledByPrimitive(ti.Name, mi.Name) {
			return api()
		}
		return d.unavailable(fmt.Sprintf("no place %s.%s for %s", ti.Name, mi.Name, s.who)), nil
	}
	d.places = max(d.places, len(cands))
	var hidden []string
	for i := range cands {
		c := cands[(d.run+i)%len(cands)]
		st, why, err := d.at(ctx, s, c, i == len(cands)-1)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", c.place.Name, err)
		}
		if why == "" {
			d.r.use(c.place.Name)
			return st, nil
		}
		hidden = append(hidden, c.place.Name+": "+why)
	}
	if !command && !slices.ContainsFunc(cands, func(c cand) bool { return c.search == nil }) {
		return viaAPI()
	}
	// No place of the phone fits the step (the rider's trip on the screen,
	// a work ride to withdraw): the caller does it on the web, where the
	// web driver goes through its place.
	if d.r.Platform != "web" && d.r.Platform != "" && d.onWeb(caller, ti.Name, mi.Name, command) {
		return api()
	}
	return d.unavailable(strings.Join(hidden, "; ")), nil
}

// onWeb reports whether an app not of the runner's platform (not for
// phones, not for the desktop) the caller enters has a place of the method.
func (d *Driver) onWeb(c reasonr.Caller, typ, method string, command bool) bool {
	for i := range d.r.UI.Apps {
		a := &d.r.UI.Apps[i]
		if slices.Contains(a.Platforms, d.r.Platform) || !d.enters(a, c) {
			continue
		}
		for _, p := range a.Places {
			if p.Type == typ && p.Method == method && p.Command == command {
				return true
			}
		}
	}
	return false
}

func (d *Driver) unavailable(why string) *reasonr.Step {
	st := d.h.NewStep()
	st.Unavailable = why
	return st
}

// shot saves a screenshot of a failure page (--artifacts).
func (d *Driver) shot(page Page, place string) {
	if d.r.Artifacts == "" || page == nil {
		return
	}
	d.r.mu.Lock()
	d.r.shots++
	n := d.r.shots
	d.r.mu.Unlock()
	name := strings.NewReplacer(":", "_", ".", "_", "/", "_").Replace(place)
	_ = os.MkdirAll(d.r.Artifacts, 0o755)
	_ = page.Screenshot(filepath.Join(d.r.Artifacts, fmt.Sprintf("%03d-%s.png", n, name)))
}

// calledByPrimitive reports whether a command is a primitive's command
// parameter somewhere in the apps: on a screen or beside the menu.
func (r *Runner) calledByPrimitive(typ, method string) bool {
	var walk func([]reasonr.UINode) bool
	walk = func(nodes []reasonr.UINode) bool {
		for i := range nodes {
			for _, pv := range nodes[i].Params {
				if c := pv.Command; c != nil && c.Type == typ && c.Method == method {
					return true
				}
			}
			if walk(nodes[i].Children) {
				return true
			}
		}
		return false
	}
	for i := range r.UI.Apps {
		if walk(r.UI.Apps[i].Nodes) {
			return true
		}
	}
	for i := range r.UI.Screens {
		if walk(r.UI.Screens[i].Nodes) {
			return true
		}
	}
	return false
}
