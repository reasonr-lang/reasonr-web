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
// One command can be called from several places (RFC §22.10), and a
// screen reached by several walks (compiler plan 0067): a test runs once,
// and a step takes the place and the walk its place in the sources picks,
// so that the tests spread over them; what no test went through, a test
// that could have goes through again after the suite (Reruns).
package places

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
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
	// Direct: open a place's screen by its address (--direct), not by
	// walking to it from the app's start: quicker, but no transition is
	// pressed or covered (compiler plan 0067).
	Direct bool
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
	graphs  map[string]*graphOf
	// steps are what each step could take, by its place in the sources;
	// reruns the runs after the suite, by run number less one.
	steps  map[string]*stepRec
	reruns []force
	// addressed are the places no walk reached, opened by their address.
	addressed map[string]bool
}

// stepRec is what a step could take in its first run: the places it could
// fill the screen of, the transitions of the walks found to them.
type stepRec struct {
	at     reasonr.StepAt
	places map[string]bool
	edges  map[string]bool
}

// force is what a rerun's step takes: a place, a transition.
type force struct {
	at          reasonr.StepAt
	place, edge string
}

// timeout is the wait for an element.
func (r *Runner) timeout() time.Duration { return r.Timeout }

// Start prepares the runner.
func (r *Runner) Start() {
	if r.Timeout == 0 {
		r.Timeout = 10 * time.Second
	}
	r.used = map[string]bool{}
	r.steps = map[string]*stepRec{}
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

// Runs is the number of runs of a test (port.TestRuns.Runs): one, the
// places and the walks spread over the tests (compiler plan 0067).
func (r *Runner) Runs(reasonr.Driver) int { return 1 }

// Reruns are the runs after the suite (port.TestRuns.Reruns): for each
// place and transition no step went through, the first step (by its place
// in the sources) that could have, once more.
func (r *Runner) Reruns() []kind.Rerun {
	r.mu.Lock()
	defer r.mu.Unlock()
	keys := make([]string, 0, len(r.steps))
	for k := range r.steps {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	first := func(has func(*stepRec) bool) *stepRec {
		for _, k := range keys {
			if has(r.steps[k]) {
				return r.steps[k]
			}
		}
		return nil
	}
	r.reruns = nil
	for _, name := range r.uncovered() {
		if st := first(func(s *stepRec) bool { return s.places[name] }); st != nil {
			r.reruns = append(r.reruns, force{at: st.at, place: name})
		} else if st := first(func(s *stepRec) bool { return s.edges[name] }); st != nil {
			r.reruns = append(r.reruns, force{at: st.at, edge: name})
		} else if st := first(func(s *stepRec) bool { return s.edges[otherApp(name, s.edges)] }); st != nil {
			// The same transition of another app: its step walks it in this one.
			r.reruns = append(r.reruns, force{at: st.at, edge: name})
		} else if to := edgeTo(name); to != "" {
			// No walk of a step went the transition's app's way (another
			// app's place took the step): a step with a place on the
			// screen it leads to walks there in its app.
			if st := first(func(s *stepRec) bool {
				for p := range s.places {
					if strings.HasPrefix(p, to+":") {
						return true
					}
				}
				return false
			}); st != nil {
				r.reruns = append(r.reruns, force{at: st.at, edge: name})
			}
		}
	}
	out := make([]kind.Rerun, len(r.reruns))
	for i, f := range r.reruns {
		out[i] = kind.Rerun{At: f.at, Run: i + 1}
	}
	return out
}

// Uncovered gives the app places and transitions no step went through
// (--coverage ui); the apps of a module the model requires are left out,
// its own tests cover them, and so are the apps of another platform.
func (r *Runner) Uncovered() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.uncovered()
}

func (r *Runner) uncovered() []string {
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
		if r.Direct {
			continue // no transition is pressed
		}
		for _, e := range r.UI.Graph(a.Name) {
			if e.Kind == reasonr.UIEdgeSection && r.used[arrived(e.To)] {
				continue
			}
			if !r.used[e.Name] && r.coverable(a, e) {
				out = append(out, e.Name)
			}
		}
	}
	sort.Strings(out)
	return out
}

// coverable reports whether a test may have to take a transition: it
// leads to a screen with a place, or one embedding a screen with a place.
func (r *Runner) coverable(a *reasonr.UIApp, e reasonr.UIEdge) bool {
	has := func(screen string) bool {
		for _, p := range a.Places {
			if p.Screen == screen {
				return true
			}
		}
		return false
	}
	if has(e.To) {
		return true
	}
	for _, x := range r.UI.Graph(a.Name) {
		if x.From == e.To && x.Kind == reasonr.UIEdgeEmbed && has(x.To) {
			return true
		}
	}
	return false
}

// byAddress notes a place no walk reaches: its screen opens by its
// address; the place is named once on the standard error.
func (r *Runner) byAddress(place, why string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.addressed == nil {
		r.addressed = map[string]bool{}
	}
	if !r.addressed[place] {
		r.addressed[place] = true
		fmt.Fprintf(os.Stderr, "ui: %s opened by its address: %s\n", place, why)
	}
}

// took records what a step could take and the walk it took.
func (r *Runner) took(at reasonr.StepAt, places []string, walks []walk, w walk) {
	r.mu.Lock()
	defer r.mu.Unlock()
	key := at.File + ":" + strconv.Itoa(at.Line)
	st := r.steps[key]
	if st == nil {
		st = &stepRec{at: at, places: map[string]bool{}, edges: map[string]bool{}}
		r.steps[key] = st
	}
	for _, p := range places {
		st.places[p] = true
	}
	for _, x := range walks {
		for _, n := range x.names() {
			st.edges[n] = true
		}
	}
	for _, h := range w {
		r.used[h.edge.Name] = true
		r.used[arrived(h.edge.To)] = true
	}
}

// arrived is the key of a screen a walk came to. A section's tabs are one
// strip: pressing a tab works alike from whichever member is shown, so a
// tab is covered once a walk came to its member — by the tab, by the
// menu or by a row that opens the section — not once per member it was
// pressed from.
func arrived(screen string) string { return "arrived:" + screen }

// forced is what the run run's step at takes: a rerun's place and transition.
func (r *Runner) forced(run int, at reasonr.StepAt) (place, edge string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if run < 1 || run > len(r.reruns) {
		return "", ""
	}
	f := r.reruns[run-1]
	if f.at != at {
		return "", ""
	}
	return f.place, f.edge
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
	// The places spread over the tests by the step's place in the
	// sources; a rerun's place comes first (compiler plan 0067).
	at, _ := reasonr.StepOf(ctx)
	s.at = at
	s.key = at.File + ":" + strconv.Itoa(at.Line)
	s.place, s.edge = d.r.forced(d.run, at)
	start := spread(s.key, len(cands))
	order := make([]cand, 0, len(cands))
	for i := range cands {
		order = append(order, cands[(start+i)%len(cands)])
	}
	if s.place != "" {
		slices.SortStableFunc(order, func(a, b cand) int {
			return boolInt(b.place.Name == s.place) - boolInt(a.place.Name == s.place)
		})
	} else if s.edge != "" {
		// A rerun for a transition goes through a place of its app.
		app := edgeApp(s.edge)
		slices.SortStableFunc(order, func(a, b cand) int {
			return boolInt(b.app.Name == app) - boolInt(a.app.Name == app)
		})
	}
	d.r.took(at, d.could(s, cands), nil, nil)
	var hidden []string
	for i := range order {
		c := order[i]
		st, why, err := d.at(ctx, s, c, i == len(order)-1)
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

// edgeApp is the app of a transition's name: "Console.Chat → Chat (…)",
// "Console → Chats (menu, …)".
func edgeApp(edge string) string {
	if i := strings.IndexAny(edge, ". "); i > 0 {
		return edge[:i]
	}
	return edge
}

// otherApp is a transition among edges that is the named one in another
// app ("Embed.Chat → Chat (…)" for "Console.Chat → Chat (…)"), or "".
func otherApp(name string, edges map[string]bool) string {
	rest := strings.TrimPrefix(name, edgeApp(name))
	if rest == name || !strings.Contains(name, " → ") {
		return ""
	}
	for e := range edges {
		if e != name && strings.HasSuffix(e, rest) && edgeApp(e)+rest == e {
			return e
		}
	}
	return ""
}

// edgeTo is the app and screen a transition leads to: "Console.Chat"
// for "Console.Chat → Chat (open, Conversation.Tasks)"; "" for a name
// that is not a transition's.
func edgeTo(edge string) string {
	i := strings.Index(edge, " → ")
	if i < 0 {
		return ""
	}
	rest := edge[i+len(" → "):]
	if j := strings.Index(rest, " ("); j >= 0 {
		rest = rest[:j]
	}
	return edgeApp(edge) + "." + rest
}

// could are the places a step may take, for the reruns of the uncovered
// ones: those whose screen parameters it gives, and those whose screen
// the walk finds by the step's row (a share stopped from its chat).
func (d *Driver) could(s *step, cands []cand) []string {
	var out []string
	for _, c := range cands {
		if c.search == nil {
			if _, ok := d.params(s, c); ok || d.byRow(c) || d.byData(s, c) {
				out = append(out, c.place.Name)
			}
		}
	}
	return out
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

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
