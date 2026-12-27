package places

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
)

// step is a test step in canonical JSON: the target, the passed arguments
// and the caller.
type step struct {
	ti     *reasonr.TypeInfo
	mi     *reasonr.MethodInfo
	caller reasonr.Caller
	arena  *reasonr.Arena
	auth   string // Authorization in the ephemeral tenant
	me     string // the identifier of the calling actor
	who    string
	target json.RawMessage
	args   map[string]json.RawMessage
	// api runs the step through the API beneath: a stream's items (a
	// stream's place is downloaded, not read with the screen).
	api func() (*reasonr.Step, error)
	// at is the step's place in the sources, key its text: it picks the
	// step's place and walk; place and edge are a rerun's (plan 0067).
	at          reasonr.StepAt
	key         string
	place, edge string
}

func (d *Driver) newStep(a *reasonr.Arena, ti *reasonr.TypeInfo, mi *reasonr.MethodInfo, caller reasonr.Caller, id reasonr.Value, args reasonr.Record) (*step, error) {
	s := &step{ti: ti, mi: mi, caller: caller, arena: a, args: map[string]json.RawMessage{}}
	var err error
	if s.auth, err = d.h.Auth(a, caller); err != nil {
		return nil, err
	}
	if caller.Subject.Kind == reasonr.KindID {
		if s.me, err = d.h.IDText(a, caller.Subject); err != nil {
			return nil, err
		}
		s.who = d.r.Schema.Type(caller.Subject.Type).Name + " " + s.me
	} else {
		s.who = strings.Join(caller.Roles, ", ")
	}
	if id.Kind != reasonr.KindNone {
		if s.target, err = d.h.AppendJSON(nil, a, reasonr.Type{Kind: reasonr.KindID, Ref: ti.Ref}, id); err != nil {
			return nil, err
		}
	}
	vals := a.Fields(args)
	for i, p := range mi.Params {
		if i >= len(vals) || vals[i].Kind == reasonr.KindNone {
			continue
		}
		t := p.Type
		t.Optional = true
		if s.args[p.Name], err = d.h.AppendJSON(nil, a, t, vals[i]); err != nil {
			return nil, err
		}
	}
	return s, nil
}

// cand is a step's place: the app, the screen and the node.
type cand struct {
	app    *reasonr.UIApp
	place  reasonr.UIPlace
	screen *reasonr.UIScreen
	node   *reasonr.UINode
	// search is a query a form's input runs as its primitive's parameter
	// (an EntityPicker's search); node is then the input bound to it.
	search *search
}

// paramBind is the command of a node's primitive parameter.
func paramBind(n *reasonr.UINode, param string) *reasonr.UIBind {
	for _, pv := range n.Params {
		if pv.Name == param {
			return pv.Command
		}
	}
	return nil
}

// root reports whether the place is beside the menu, on no screen.
func (c cand) root() bool { return c.place.Screen == "" && c.search == nil }

// dataPath is the app API address the place's screen reads its data at:
// the manifest for the app's root.
func (c cand) dataPath() string {
	if c.root() {
		return "/app/" + c.app.Name
	}
	return "/app/" + c.app.Name + "/" + c.screen.Name
}

// search is a primitive's query parameter of a form's input: a place the
// user reaches by filling the form and opening the input.
type search struct {
	param string         // the parameter: search
	form  string         // the form's place
	node  int            // the form's node: the screen data says whether it is hidden
	on    *reasonr.UIArg // the form's target, when it is a field of a card's data
	input string         // the input's label: input:<form place>.<field>
}

// candidates are the applicable places of a step (RFC §27.3, item 1): the
// caller has the app, and the place's fixed values match the step's
// arguments. Visibility is checked on the screen. On the web, web apps
// come first and mobile ones go through the same web runtime; on a phone,
// only the apps for phones. With --place a step has only that place.
func (d *Driver) candidates(s *step, command bool) []cand {
	var apps []reasonr.UIApp
	for i := range d.r.UI.Apps {
		if d.r.on(&d.r.UI.Apps[i]) {
			apps = append(apps, d.r.UI.Apps[i])
		}
	}
	sort.SliceStable(apps, func(i, j int) bool { return web(&apps[i]) && !web(&apps[j]) })
	var out []cand
	for i := range apps {
		a := &apps[i]
		if !d.enters(a, s.caller) {
			continue
		}
		for _, p := range a.Places {
			if p.Type != s.ti.Name || p.Method != s.mi.Name || p.Command != command {
				continue
			}
			var sc *reasonr.UIScreen
			var n *reasonr.UINode
			if p.Screen == "" {
				// Beside the menu: on every screen of the app (plan 0067).
				sc = &reasonr.UIScreen{Nodes: a.Nodes}
				n = findNode(a.Nodes, p.Node)
			} else {
				sc = d.r.UI.Screen(p.Screen)
				n = sc.Node(p.Node)
			}
			if n != nil && p.Param != "" {
				// A primitive's control calls its command (plan 0067): the
				// node binds that command for the step.
				b := paramBind(n, p.Param)
				if b == nil {
					continue
				}
				cp := *n
				cp.Bind = b
				n = &cp
			}
			if n == nil || !fixed(s, n) {
				continue
			}
			out = append(out, cand{app: d.r.UI.App(a.Name), place: p, screen: sc, node: n})
		}
	}
	if !command {
		out = append(out, d.searches(s, apps)...)
	}
	// --place narrows the places of its method's steps; the other steps are as usual.
	for _, c := range out {
		if c.place.Name == d.r.Place {
			return []cand{c}
		}
	}
	return out
}

// searches are the inputs of the apps' forms and filters whose primitive
// runs the step's query as a parameter (an EntityPicker's search): a form's
// input passes the form's values to it. They are places of the step, though
// not of the coverage: the form or the list they serve is.
func (d *Driver) searches(s *step, apps []reasonr.UIApp) []cand {
	var out []cand
	for i := range apps {
		a := &apps[i]
		if !d.enters(a, s.caller) {
			continue
		}
		app := d.r.UI.App(a.Name)
		for _, name := range a.Screens {
			sc := d.r.UI.Screen(name)
			if sc == nil {
				continue
			}
			var walk func(ns []reasonr.UINode, form string, formNode int, formOn *reasonr.UIArg)
			walk = func(ns []reasonr.UINode, form string, formNode int, formOn *reasonr.UIArg) {
				for i := range ns {
					n := &ns[i]
					f, fn, on := form, formNode, formOn
					if n.Bind != nil {
						f, fn, on = placeName(a, sc.Name, n.ID), n.ID, n.Bind.Target
					}
					if f != "" && n.Kind == "field" && n.Input {
						for _, pv := range n.Params {
							if q := pv.Query; q != nil && q.Type == s.ti.Name && q.Method == s.mi.Name {
								node := &reasonr.UINode{ID: n.ID, Kind: n.Kind, Field: n.Field, Bind: q}
								out = append(out, cand{app: app, screen: sc, node: node,
									place:  reasonr.UIPlace{Name: f + "." + n.Field + ":" + pv.Name, Screen: sc.Name, Node: n.ID, Type: q.Type, Method: q.Method},
									search: &search{param: pv.Name, form: f, node: fn, on: on, input: "input:" + f + "." + n.Field}})
							}
						}
					}
					walk(n.Children, f, fn, on)
				}
			}
			walk(sc.Nodes, "", 0, nil)
		}
	}
	return out
}

// picked reports whether the step's query is a picker's search of an input
// in any app, whoever enters it.
func (d *Driver) picked(s *step) bool {
	for i := range d.r.UI.Apps {
		a := &d.r.UI.Apps[i]
		for _, name := range a.Screens {
			sc := d.r.UI.Screen(name)
			if sc == nil {
				continue
			}
			var found bool
			var walk func(ns []reasonr.UINode)
			walk = func(ns []reasonr.UINode) {
				for i := range ns {
					n := &ns[i]
					if n.Kind == "field" && n.Input {
						for _, pv := range n.Params {
							if q := pv.Query; q != nil && q.Type == s.ti.Name && q.Method == s.mi.Name {
								found = true
							}
						}
					}
					walk(n.Children)
				}
			}
			walk(sc.Nodes)
			if found {
				return true
			}
		}
	}
	return false
}

// searchedIn reports whether an input of the app's screens runs the query
// typ.method as its primitive's parameter (a picker's search).
func (d *Driver) searchedIn(a *reasonr.UIApp, typ, method string) bool {
	found := false
	var walk func(ns []reasonr.UINode)
	walk = func(ns []reasonr.UINode) {
		for i := range ns {
			n := &ns[i]
			if n.Kind == "field" && n.Input {
				for _, pv := range n.Params {
					if q := pv.Query; q != nil && q.Type == typ && q.Method == method {
						found = true
					}
				}
			}
			walk(n.Children)
		}
	}
	for _, name := range a.Screens {
		if sc := d.r.UI.Screen(name); sc != nil {
			walk(sc.Nodes)
		}
	}
	return found
}

// shown reports whether a place of any app, whoever enters it, runs the
// step's method.
func (d *Driver) shown(s *step) bool {
	for i := range d.r.UI.Apps {
		for _, p := range d.r.UI.Apps[i].Places {
			if p.Type == s.ti.Name && p.Method == s.mi.Name {
				return true
			}
		}
	}
	return false
}

// placeName is the name of the place of a screen's node in an app, or "".
func placeName(a *reasonr.UIApp, screen string, node int) string {
	for _, p := range a.Places {
		if p.Screen == screen && p.Node == node && p.Param == "" {
			return p.Name
		}
	}
	return ""
}

func web(a *reasonr.UIApp) bool {
	for _, p := range a.Platforms {
		if p == "web" {
			return true
		}
	}
	return false
}

func (d *Driver) enters(a *reasonr.UIApp, c reasonr.Caller) bool {
	if c.Subject.Kind == reasonr.KindID {
		if ti := d.r.Schema.Type(c.Subject.Type); ti != nil {
			for _, x := range a.Actors {
				if x == ti.Name {
					return true
				}
			}
		}
	}
	for _, r := range c.Roles {
		for _, x := range a.Roles {
			if x == r {
				return true
			}
		}
	}
	return false
}

// fixed reports whether the place's fixed values match the step's
// arguments: the target me is the caller, constants are the step's values.
func fixed(s *step, n *reasonr.UINode) bool {
	b := n.Bind
	if b == nil {
		return false
	}
	if t := b.Target; t != nil && t.From == reasonr.UIFromMe && unquote(s.target) != s.me {
		return false
	}
	for _, a := range b.Args {
		if a.From == reasonr.UIFromExpr && a.Expr != nil && a.Expr.Func == "" {
			if v, ok := s.args[a.Name]; ok && !jsonEqual(v, a.Expr.Value) {
				return false
			}
		}
	}
	return true
}

// params gives the screen parameters of a place from the step's arguments:
// by the place's bindings, by the target type, by name (RFC §27.3: orderId = o1).
func (d *Driver) params(s *step, c cand) (url.Values, bool) {
	q := url.Values{}
	for _, p := range c.screen.Params {
		var v json.RawMessage
		for _, a := range bindArgs(c.node) {
			if a.From == reasonr.UIFromParam && a.Field == p.Name {
				v = s.value(c.node, a)
			}
		}
		// An argument of the parameter's name before the target: a record
		// made from another's screen (a background topic from its chat)
		// is not the screen's record.
		if v == nil {
			v = s.args[p.Name]
		}
		if v == nil && s.target != nil && strings.TrimSuffix(p.Type, "?") == entityName(s.ti)+".Id" {
			v = s.target
		}
		if v == nil {
			// A field of a composite target: the campaign of a survey's
			// exposure keyed by campaign and person.
			v = keyField(s.target, p.Name)
		}
		if v == nil {
			if !strings.HasSuffix(p.Type, "?") {
				return nil, false
			}
			continue
		}
		q.Set(p.Name, string(v))
	}
	if after := d.h.After(); after != "" {
		q.Set("_after", after)
	}
	return q, true
}

// byRow reports whether a command place in a row whose screen parameters
// the step does not give is found by the walk: on the screen whose list
// holds the row (an alert's row on its workflow's page).
func (d *Driver) byRow(c cand) bool {
	return !d.r.Direct && !c.root() && c.place.Command && rowNode(c.node) != 0
}

// dataArgs are the step's values of a command place's arguments its
// screen's data give (Connection.Create(serverUrl: url) on a registry
// server's page): the walk finds the screen whose record holds them.
func dataArgs(s *step, c cand) []reasonr.UIArg {
	if !c.place.Command || c.node == nil || c.node.Bind == nil {
		return nil
	}
	var out []reasonr.UIArg
	for _, a := range c.node.Bind.Args {
		if a.From == reasonr.UIFromData && s.args[a.Name] != nil {
			out = append(out, a)
		}
	}
	return out
}

// byData reports whether a command place whose screen parameters the step
// does not give is found by the walk by its screen's record (dataArgs).
func (d *Driver) byData(s *step, c cand) bool {
	return !d.r.Direct && !c.root() && len(dataArgs(s, c)) > 0
}

// someParams are the screen parameters the step gives.
func (d *Driver) someParams(s *step, c cand) url.Values {
	q := url.Values{}
	for _, p := range c.screen.Params {
		for _, a := range bindArgs(c.node) {
			if a.From == reasonr.UIFromParam && a.Field == p.Name {
				if v := s.value(c.node, a); v != nil {
					q.Set(p.Name, string(v))
				}
			}
		}
		if q.Get(p.Name) == "" && s.args[p.Name] != nil {
			q.Set(p.Name, string(s.args[p.Name]))
		}
	}
	return q
}

func bindArgs(n *reasonr.UINode) []reasonr.UIArg {
	out := append([]reasonr.UIArg(nil), n.Bind.Args...)
	if n.Bind.Target != nil {
		out = append(out, *n.Bind.Target)
	}
	return out
}

// value is the step's value for an argument or the target of a place.
func (s *step) value(n *reasonr.UINode, a reasonr.UIArg) json.RawMessage {
	if n.Bind.Target != nil && a.Name == n.Bind.Target.Name && a.Type == n.Bind.Target.Type {
		return s.target
	}
	return s.args[a.Name]
}

// at runs a step in the place c; why != "" — the place is not applicable
// (hidden, no row, the screen parameters cannot be filled). last is the
// step's last place: if it is not applicable either, a screenshot is saved.
func (d *Driver) at(ctx context.Context, s *step, c cand, last bool) (*reasonr.Step, string, error) {
	q, ok := d.params(s, c)
	if !ok && !d.byRow(c) && !d.byData(s, c) {
		return nil, "cannot fill the screen parameters of " + c.screen.Name, nil
	}
	if !c.place.Command {
		for name := range d.filters(s, c) {
			if !enterable(c.node, name) {
				return nil, "no input " + name, nil
			}
		}
	}
	page, err := d.r.Open(ctx, Session{Authorization: s.auth, Me: s.me, Label: s.who})
	if err != nil {
		return nil, "", err
	}
	defer page.Close()
	// The step's user is in the zone it gives the query's callerZone: the
	// app sends it from the screen's first read on (compiler plan 0047).
	if z, ok := callerZone(s, c); ok {
		if err := page.SetZone(z); err != nil {
			return nil, "", err
		}
	}
	path := "/ui/" + url.PathEscape(c.app.Name) + "/" + url.PathEscape(c.screen.Name) + "?" + q.Encode()
	if c.root() {
		path = "/ui/" + url.PathEscape(c.app.Name)
	}
	var st *reasonr.Step
	var why string
	switch {
	case c.place.Command:
		st, why, err = d.command(ctx, page, s, c, path)
	case c.search != nil:
		st, why, err = d.searched(ctx, page, s, c, path)
	default:
		st, why, err = d.query(ctx, page, s, c, path)
	}
	// An exception the app did not catch fails the step: the user would
	// see a broken screen, whatever the command answered.
	if thrown := page.Thrown(); err == nil && len(thrown) > 0 {
		err = fmt.Errorf("the page threw: %s", strings.Join(thrown, "; "))
	}
	if err != nil || why != "" && last {
		d.shot(page, c.place.Name)
	}
	if err == nil && why == "" && d.r.Done != nil {
		d.r.Done(ctx, page, c.place.Name, s.who)
	}
	return st, why, err
}

// errNoScreen: the app shows the caller a problem instead of the screen
// (the manifest the caller gets has no such screen).
var errNoScreen = errors.New("the app has no such screen for the caller")

// shown waits for the screen of c or for the app's problem instead of it.
// The runtime puts the screen on the page once its data came; a screen
// whose every node the server hid is empty, so it is waited for in the
// page, not on screen.
func shown(page Page, c cand) error {
	want := At("screen:" + c.app.Name + "." + c.screen.Name)
	if c.root() {
		// Beside the menu: the place's own label, on whatever screen opens first.
		want = At("place:" + c.place.Name)
		if c.place.Param != "" {
			want = At("call:" + c.place.Name)
		}
	}
	i, err := page.WaitFor(0, true, want, At("problem"))
	if err != nil {
		return err
	}
	if i != 0 {
		return errNoScreen
	}
	return nil
}

// enterable reports whether a place lets the user enter its argument name:
// a field input of it (a node of kind "field") is among the node's
// descendants, as a filter is.
func enterable(n *reasonr.UINode, name string) bool {
	for i := range n.Children {
		ch := &n.Children[i]
		if ch.Kind == "field" && ch.Input && ch.Field == name || enterable(ch, name) {
			return true
		}
	}
	return false
}

// route is the walk to a place's screen (compiler plan 0067): found with
// the screen data before any press, taken by the step's place in the
// sources; nil with --direct and beside the menu, where the screen opens
// by its address.
func (d *Driver) route(ctx context.Context, s *step, c cand) (walk, error) {
	if d.r.Direct || c.root() {
		return nil, nil
	}
	q, full := d.params(s, c)
	var row string // the row the screen's list must hold, when the step gives not all its parameters
	if !full {
		q = d.someParams(s, c)
		if rowNode(c.node) != 0 {
			row = unquote(rowKeyOf(s, c.node))
		}
	}
	want := map[string]json.RawMessage{}
	for k := range q {
		if k != "_after" {
			want[k] = json.RawMessage(q.Get(k))
		}
	}
	var data []reasonr.UIArg // the record the screen's data must show
	if !full {
		data = dataArgs(s, c)
	}
	walks, err := d.walks(ctx, s, c, want, row, data)
	if err != nil {
		return nil, err
	}
	if len(walks) == 0 {
		// A place the data hide is hidden; one they show that no walk
		// reaches is the model's or the catalog's bug, unless the step
		// expects an error the UI keeps a person from making.
		var sd screenData
		if d.get(ctx, s, c.dataPath()+"?"+q.Encode(), &sd) != nil || hiddenIn(&sd, c.screen, c.node.ID) {
			return nil, errNoScreen
		}
		// A check of a record no walk reaches, whose screen the step gives
		// every parameter of (a list keeps the record behind a filter):
		// the screen opens by its address, as before the walk, and the
		// place is named once. A command stays not applicable: its step
		// may expect an error the UI keeps a person from making.
		if full && s.mi.Kind == reasonr.MethodQuery {
			d.r.byAddress(c.place.Name, "no transition leads to the record for "+s.who)
			return nil, nil
		}
		// A record the screen's data answer an error for (one not found)
		// is in no list to open: the UI does not let the step run.
		if failedIn(&sd, c.screen, c.node.ID) {
			return nil, errNoRecord
		}
		// Not applicable: a step that expects an error the UI does not let
		// a person make passes; any other fails with it (the VM's FailUI).
		return nil, fmt.Errorf("%w: the place %s is on %s, no transition leads there for %s", errUnreachable, c.place.Name, c.screen.Name, s.who)
	}
	w := pick(walks, s.key, s.edge)
	debugf("walk: picked %v (forced %q)", w.names(), s.edge)
	d.r.took(s.at, nil, walks, w)
	return w, nil
}

// open opens a place's screen as a person does: it presses the walk's
// transitions from the app's start; with no walk it goes to the address.
func (d *Driver) open(page Page, c cand, path string, w walk) error {
	if w == nil {
		if err := page.Goto(path); err != nil {
			return err
		}
		return shown(page, c)
	}
	if err := d.follow(page, c.app, w); err != nil {
		return &broken{fmt.Errorf("the walk %s: %w", strings.Join(w.names(), " › "), err)}
	}
	return shown(page, c)
}

// broken is a walk the app does not let a person take: a transition that
// does not lead where the graph says, a place no transition reaches. It
// fails the step, not only the place.
type broken struct{ err error }

func (b *broken) Error() string { return b.err.Error() }
func (b *broken) Unwrap() error { return b.err }

// opened is the answer of opening a place's screen: its data, or why the
// place is not applicable; err — the step fails.
func (d *Driver) opened(ctx context.Context, page Page, s *step, c cand, path string) (*screenData, string, error) {
	w, err := d.route(ctx, s, c)
	if err == nil {
		var resp0 Response
		q, full := d.params(s, c)
		if !full {
			q = d.someParams(s, c)
		}
		resp0, err = page.Expect(func(method, u string) bool {
			return method == "GET" && urlPath(u) == c.dataPath() && sameParams(u, q)
		}, func() error { return d.open(page, c, path, w) })
		return d.parsed(c, resp0, err)
	}
	return d.parsed(c, nil, err)
}

// parsed is the opened screen's data from its answer, or why the place is
// not applicable; err — the step fails.
func (d *Driver) parsed(c cand, resp Response, err error) (*screenData, string, error) {
	var b *broken
	switch {
	case errors.As(err, &b):
		return nil, "", b
	case errors.Is(err, errNoScreen):
		return nil, "the place is hidden", nil
	case errors.Is(err, errUnreachable):
		return nil, err.Error(), nil
	case errors.Is(err, errNoRecord):
		return nil, "no transition leads to the record: its data answer an error", nil
	case err != nil:
		return nil, "the screen did not open: " + err.Error(), nil
	}
	body, err := resp.Body()
	if err != nil {
		return nil, "", err
	}
	sd := &screenData{}
	if c.root() {
		// The manifest: the states of the app's root layout.
		var m struct {
			States map[string]nodeState `json:"states"`
		}
		if err := json.Unmarshal(body, &m); err != nil {
			return nil, "", fmt.Errorf("the manifest: %w", err)
		}
		sd.Nodes = m.States
	} else if err := json.Unmarshal(body, sd); err != nil {
		return nil, "", fmt.Errorf("screen data: %w", err)
	}
	return sd, "", nil
}

// rowNode is the table or list node in whose row the place stands, or 0.
func rowNode(n *reasonr.UINode) int {
	for _, a := range bindArgs(n) {
		if a.From == reasonr.UIFromRow {
			return a.Node
		}
	}
	return 0
}

// prefilled reports whether an input starts with a value of the row, the
// data or the event the place stands in.
func prefilled(a reasonr.UIArg) bool {
	return a.From == reasonr.UIFromRow || a.From == reasonr.UIFromData || a.From == reasonr.UIFromEvent
}

// rowKeyOf is the step's value that names the row a place stands in: the
// target when the row gives it, else the row's identifier argument (a
// person's pin of an agent: the agent's row, the person from the screen;
// a record created from a row: the row's id, not the new record's).
func rowKeyOf(s *step, n *reasonr.UINode) json.RawMessage {
	if t := n.Bind.Target; t != nil && t.From == reasonr.UIFromRow {
		return s.target
	}
	for _, a := range n.Bind.Args {
		if f := cmpOr(a.Field, a.Name); a.From == reasonr.UIFromRow && (f == "id" || strings.HasSuffix(f, "Id")) {
			return s.args[a.Name]
		}
	}
	return s.target
}

func (d *Driver) command(ctx context.Context, page Page, s *step, c cand, path string) (*reasonr.Step, string, error) {
	sd, why, err := d.opened(ctx, page, s, c, path)
	if why != "" || err != nil {
		return nil, why, err
	}
	// A place the server hid (the caller may not run it in the record's
	// state, or at all) is not waited for on the page.
	if hiddenIn(sd, c.screen, c.node.ID) {
		return nil, "the place is hidden", nil
	}
	if why, err := targetIn(sd, s, c); why != "" || err != nil {
		return nil, why, err
	}
	if c.place.Param != "" {
		return d.call(ctx, page, s, c)
	}
	var scope *Loc
	if list := rowNode(c.node); list != 0 {
		listPlace := placeName(c.app, c.screen.Name, list)
		id := unquote(rowKeyOf(s, c.node))
		ok, err := d.findRow(page, listPlace, id)
		if err != nil {
			return nil, "", err
		}
		if !ok {
			return nil, "no row " + id, nil
		}
		item := At("item:" + listPlace + ":" + id)
		scope = &item
	}
	in := func(label string) Loc {
		if scope == nil {
			return At(label)
		}
		return scope.In(label)
	}
	name := c.place.Name
	place := in("place:" + name)
	// The place, or a control that holds it (a "⋯" menu, plan 0067).
	if _, err := page.WaitFor(3*time.Second, true, place, Loc{Holds: "place:" + name, Within: scope}, HolderOf("place:"+name)); err != nil {
		return nil, "the place is hidden", nil
	}
	if err := d.reveal(page, place); err != nil {
		return nil, "", &broken{err}
	}
	if open := in("open:" + name); page.Count(open) > 0 || page.Count(HolderOf("open:"+name)) > 0 {
		if err := d.reveal(page, open); err != nil {
			return nil, "", &broken{err}
		}
		if err := page.Click(open); err != nil {
			return nil, "", err
		}
	}
	// The step's new identifiers — for the new values of the place.
	var ids []string
	if t := c.node.Bind.Target; t != nil && t.From == reasonr.UIFromNew {
		ids = append(ids, unquote(s.target))
	}
	for _, a := range c.node.Bind.Args {
		if a.From == reasonr.UIFromNew && s.args[a.Name] != nil {
			ids = append(ids, unquote(s.args[a.Name]))
		}
	}
	if len(ids) > 0 {
		if err := page.SetIDs(ids); err != nil {
			return nil, "", err
		}
	}
	for _, a := range bindArgs(c.node) {
		v := s.value(c.node, a)
		if !a.Input || v == nil {
			continue
		}
		label := "input:" + name + "." + a.Name
		if !d.hasInput(page, label) {
			// A value of the row or the data a control without a form
			// (a Button) passes as it is.
			if prefilled(a) && page.Count(HolderOf(label)) == 0 {
				continue
			}
			// An input on a wizard's later step: its Next holds it (plan 0067).
			if page.Count(HolderOf(label)) == 0 || d.reveal(page, At(label)) != nil || !d.hasInput(page, label) {
				return nil, "no input " + a.Name, nil
			}
		}
		var x any
		_ = json.Unmarshal(v, &x)
		if err := page.SetInput(label, x); err != nil {
			return nil, "", err
		}
	}
	suffix := c.postPath()
	if s.mi.Create && s.target != nil {
		// A create command: the engine issues the identifier, and the test
		// chose it. The runtime sends the target the test puts here, and the
		// test mode app API takes it.
		var target any
		_ = json.Unmarshal(s.target, &target)
		if err := page.SetTarget(target); err != nil {
			return nil, "", err
		}
	}
	submit := in("submit:" + name)
	if page.Count(submit) == 0 {
		submit = Loc{Label: "submit:" + name, Last: true} // the form dialog is outside the row
	}
	if err := d.reveal(page, submit); err != nil {
		return nil, "", &broken{err}
	}
	return d.press(ctx, page, s, suffix, submit)
}

// postPath is the address a place's command is posted to; the app's root is _app.
func (c cand) postPath() string {
	screen := c.screen.Name
	if c.root() {
		screen = "_app"
	}
	return "/app/" + c.app.Name + "/" + screen + "/" + strconv.Itoa(c.node.ID)
}

// call runs a step through a primitive's control that calls its command
// (compiler plan 0067): call:<place>[:<row>], the one whose passed values
// are the step's; the values it does not pass, the person types into its
// form (input:<place>.<name>). A control that holds it (a thumb down that
// asks why) is pressed first.
func (d *Driver) call(ctx context.Context, page Page, s *step, c cand) (*reasonr.Step, string, error) {
	// The control of the step's record (its row, or the record the
	// primitive passes as the target), else the primitive's one.
	label := "call:" + c.place.Name
	// The record the control stands at: the target, or an identifier the
	// primitive passes (a report of a message: a new report, the message's row).
	var keys, keyArgs []string
	if s.target != nil {
		keys, keyArgs = append(keys, unquote(s.target)), append(keyArgs, "")
	}
	for _, a := range c.node.Bind.Args {
		if v := s.args[a.Name]; a.From == reasonr.UIFromProvided && strings.HasSuffix(a.Name, "Id") && v != nil && string(v) != "null" {
			keys, keyArgs = append(keys, unquote(v)), append(keyArgs, a.Name)
		}
	}
	rowArg := "" // the argument the row gives: the control passes it, not the step
	if len(keys) > 0 {
		locs := []Loc{At(label), HolderOf(label)}
		for _, k := range keys {
			locs = append(locs, At(label+":"+k), HolderOf(label+":"+k))
		}
		// The primitive draws its controls once its data come.
		_, _ = page.WaitFor(d.r.timeout(), true, locs...)
		for i, k := range keys {
			withRow := label + ":" + k
			if i == 0 && rowNode(c.node) != 0 || page.Count(At(withRow)) > 0 || page.Count(HolderOf(withRow)) > 0 {
				label, rowArg = withRow, keyArgs[i]
				break
			}
		}
	}
	var given []reasonr.UIArg
	for _, a := range c.node.Bind.Args {
		if a.From == reasonr.UIFromProvided && a.Name != rowArg && s.args[a.Name] != nil && string(s.args[a.Name]) != "null" {
			given = append(given, a)
		}
	}
	find := func() (Loc, []reasonr.UIArg, bool) {
		for n := len(given); n >= 0; n-- {
			for _, sub := range subsets(given, n) {
				l := At(label)
				if n > 0 {
					l.Values = valuesJSON(s, sub)
				} else if len(given) > 0 {
					l.Bare = true // one that fixes values passes others than the step's
				}
				if page.Count(l) > 0 {
					var rest []reasonr.UIArg
					for _, a := range given {
						if !slices.ContainsFunc(sub, func(x reasonr.UIArg) bool { return x.Name == a.Name }) {
							rest = append(rest, a)
						}
					}
					return l, rest, true
				}
			}
		}
		return Loc{}, nil, false
	}
	_, _ = page.WaitFor(3*time.Second, true, At(label), HolderOf(label))
	l, rest, ok := find()
	if !ok || len(rest) > 0 {
		// A holder shows the control that passes more of the values: a
		// dialog asking for the rest. It is pressed once: the dialog then
		// covers it, and what it shows is what there is.
		if page.Count(HolderOf(label)) > 0 {
			if err := page.Click(HolderOf(label)); err != nil {
				return nil, "", err
			}
			_, _ = page.WaitFor(time.Second, true, Loc{Label: label, Values: "x"})
			l2, rest2, ok2 := find()
			if ok2 && (!ok || len(rest2) < len(rest)) {
				// The holder showed the control (a dialog's): the rest is typed in it.
				l, rest, ok = l2, rest2, true
			}
		}
	}
	if !ok {
		return nil, "no control " + label, nil
	}
	if err := d.reveal(page, l); err != nil {
		return nil, "", &broken{err}
	}
	for _, a := range rest {
		typed := false
		for _, il := range []string{"input:" + c.place.Name + "." + a.Name, "input:" + placeName(c.app, c.place.Screen, c.node.ID) + "." + a.Name} {
			if page.Count(At(il)) > 0 {
				if err := page.Type(At(il), unquote(s.args[a.Name])); err != nil {
					return nil, "", err
				}
				typed = true
				break
			}
		}
		if !typed {
			return nil, "no input " + a.Name + " for " + label, nil
		}
	}
	return d.press(ctx, page, s, c.postPath(), l)
}

// subsets are the arguments' subsets of n elements, in their order.
func subsets(args []reasonr.UIArg, n int) [][]reasonr.UIArg {
	if n == 0 {
		return [][]reasonr.UIArg{nil}
	}
	if len(args) < n {
		return nil
	}
	var out [][]reasonr.UIArg
	for _, rest := range subsets(args[1:], n-1) {
		out = append(out, append([]reasonr.UIArg{args[0]}, rest...))
	}
	return append(out, subsets(args[1:], n)...)
}

// valuesJSON are the step's values of arguments as a control passes them: {"score":1}.
func valuesJSON(s *step, args []reasonr.UIArg) string {
	var b strings.Builder
	b.WriteByte('{')
	for i, a := range args {
		if i > 0 {
			b.WriteByte(',')
		}
		k, _ := json.Marshal(a.Field)
		if a.Field == "" {
			k, _ = json.Marshal(a.Name)
		}
		b.Write(k)
		b.WriteByte(':')
		var buf bytes.Buffer
		_ = json.Compact(&buf, s.args[a.Name])
		b.Write(buf.Bytes())
	}
	b.WriteByte('}')
	return b.String()
}

// press presses a control that posts a command and checks the answer:
// the step's result, what the user was shown.
func (d *Driver) press(ctx context.Context, page Page, s *step, suffix string, control Loc) (*reasonr.Step, string, error) {
	resp, err := page.Expect(func(method, u string) bool {
		return method == "POST" && strings.HasSuffix(urlPath(u), suffix)
	}, func() error { return page.Click(control) })
	if err != nil {
		return nil, "", fmt.Errorf("the command response: %w", err)
	}
	body, err := resp.Body()
	if err != nil {
		return nil, "", err
	}
	st := d.h.NewStep()
	if err := d.h.Response(st, resp.Status(), body, s.caller, s.arena); err != nil {
		return nil, "", err
	}
	// What the response gives the user — its errors and its notifications
	// to the initiator — must reach them: the runtime's receipts say so
	// (pilot plan F16).
	var want []string
	for _, be := range st.Errors {
		want = append(want, "error:"+be.Name)
	}
	for _, n := range st.Notifications {
		if ti := d.r.Schema.Type(n.Owner); ti != nil && int(n.Name) < len(ti.Methods) {
			want = append(want, "notification:"+ti.Methods[n.Name].Name)
		}
	}
	if err := d.received(page, want); err != nil {
		return nil, "", err
	}
	if err := d.h.Captured(ctx, st); err != nil {
		return nil, "", err
	}
	return st, "", nil
}

// received waits for the runtime's receipts of what the step gave the user
// (kind:name, window.__reasonr.receipts); one that does not come is the
// engine's answer the UI did not show. A page without the list has a
// runtime older than receipts: nothing is checked.
func (d *Driver) received(page Page, want []string) error {
	if len(want) == 0 {
		return nil
	}
	var got []string
	for end := time.Now().Add(3 * time.Second); ; {
		var ok bool
		var err error
		if got, ok, err = page.Receipts(); err != nil {
			return err
		} else if !ok {
			return nil
		}
		if missing := absent(want, got); len(missing) == 0 {
			return nil
		} else if time.Now().After(end) {
			return fmt.Errorf("the engine sent %s, and the UI did not show it", strings.Join(missing, ", "))
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// absent are the wanted ones not got.
func absent(want, got []string) []string {
	have := map[string]bool{}
	for _, g := range got {
		have[g] = true
	}
	var out []string
	for _, w := range want {
		if !have[w] {
			out = append(out, w)
		}
	}
	return out
}

// changed waits until the labels starting with prefix are not before.
func changed(page Page, prefix string, before []string, timeout time.Duration) bool {
	for end := time.Now().Add(timeout); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
		if now, err := page.Labels(prefix); err == nil && !slices.Equal(now, before) {
			return true
		}
	}
	return false
}

// hasInput waits until an input set its setter.
func (d *Driver) hasInput(page Page, label string) bool {
	for end := time.Now().Add(d.r.Timeout); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
		if ok, err := page.HasInput(label); err == nil && ok {
			return true
		}
	}
	return false
}

// screenData is the screen data response.
type screenData struct {
	Nodes map[string]nodeState `json:"nodes"`
}

// nodeState is a node's state in the screen data.
type nodeState struct {
	Data    json.RawMessage   `json:"data"`
	Errors  []json.RawMessage `json:"errors"`
	Hidden  bool              `json:"hidden"`
	Pending bool              `json:"pending"`
	Target  json.RawMessage   `json:"target"`
	// Rows: a row's nodes visible in each row; Members: a section's members the caller sees.
	Rows    map[string][]bool `json:"rows"`
	Members []bool            `json:"members"`
}

// hiddenNode reports whether the screen data hides the node, or the caller
// may not run the query of a node it stands in (a card the caller may not
// read draws none of its actions). A card that found nothing or answered a
// business error may still offer its actions: it is looked for on the page.
func hiddenNode(resp Response, screen *reasonr.UIScreen, node int) bool {
	body, err := resp.Body()
	if err != nil {
		return false
	}
	var sd screenData
	if json.Unmarshal(body, &sd) != nil {
		return false
	}
	return hiddenIn(&sd, screen, node)
}

// hiddenIn is hiddenNode of parsed screen data.
func hiddenIn(sd *screenData, screen *reasonr.UIScreen, node int) bool {
	for _, id := range append(ancestors(screen.Nodes, node), node) {
		ns, ok := sd.Nodes[strconv.Itoa(id)]
		if !ok {
			continue
		}
		if ns.Hidden {
			return true
		}
		if id != node && !ns.Pending && forbidden(ns.Errors) {
			return true
		}
	}
	return false
}

// errNoRecord: the place's record answers an error, so no walk reaches it.
var errNoRecord = errors.New("no walk reaches the record")

// failedIn reports whether the node of a place or one it stands in
// answered an error in the screen data.
func failedIn(sd *screenData, screen *reasonr.UIScreen, node int) bool {
	for _, id := range append(ancestors(screen.Nodes, node), node) {
		if ns, ok := sd.Nodes[strconv.Itoa(id)]; ok && !ns.Pending && len(ns.Errors) > 0 {
			return true
		}
	}
	return false
}

func forbidden(errs []json.RawMessage) bool {
	for _, raw := range errs {
		var e struct {
			Name string `json:"name"`
		}
		if json.Unmarshal(raw, &e) == nil && e.Name == "forbidden" {
			return true
		}
	}
	return false
}

// ancestors are the nodes a node stands in, outermost first.
func ancestors(nodes []reasonr.UINode, id int) []int {
	for i := range nodes {
		n := &nodes[i]
		if n.ID == id {
			return []int{}
		}
		if path := ancestors(n.Children, id); path != nil {
			return append([]int{n.ID}, path...)
		}
	}
	return nil
}

// targetShown checks a place whose target is a field of the screen data
// (a card's action) or the app computes it (the one surge policy): the
// screen shows the step's target, or the place acts on another record and
// does not fit the step.
func targetIn(sd *screenData, s *step, c cand) (string, error) {
	t := c.node.Bind.Target
	if t == nil || t.From != reasonr.UIFromData && t.From != reasonr.UIFromExpr || s.target == nil {
		return "", nil
	}
	if t.From == reasonr.UIFromExpr {
		// The record the app computes for the place (the one surge policy):
		// a step on another one does not run there.
		ns, ok := sd.Nodes[strconv.Itoa(c.node.ID)]
		if ok && len(ns.Target) > 0 && unquote(ns.Target) != unquote(s.target) {
			return "the place acts on " + unquote(ns.Target) + ", not " + unquote(s.target), nil
		}
		return "", nil
	}
	var rec map[string]json.RawMessage
	if ns, ok := sd.Nodes[strconv.Itoa(t.Node)]; ok && len(ns.Data) > 0 {
		_ = json.Unmarshal(ns.Data, &rec)
	}
	if v, ok := rec[t.Field]; !ok || unquote(v) != unquote(s.target) {
		return "the screen shows another record than " + unquote(s.target), nil
	}
	return "", nil
}

func (d *Driver) query(ctx context.Context, page Page, s *step, c cand, path string) (*reasonr.Step, string, error) {
	dataPath := c.dataPath()
	sd, why, err := d.opened(ctx, page, s, c, path)
	if why != "" || err != nil {
		return nil, why, err
	}
	ns, ok := sd.Nodes[strconv.Itoa(c.node.ID)]
	if !ok || ns.Hidden {
		return nil, "the place is hidden", nil
	}
	if s.mi.Stream && s.api != nil {
		// A stream (plan 0047) is not read with the screen: its place
		// downloads it as a file. The step enters the filters the user
		// would, and its items are the same query's through the API.
		if err := d.enter(page, c, d.filters(s, c)); err != nil {
			return nil, "filters: " + err.Error(), nil
		}
		st, err := s.api()
		return st, "", err
	}
	data := ns.Data
	// Filters: the step's values that are not in the screen data are entered.
	if filters := d.filters(s, c); len(filters) > 0 || ns.Pending {
		suffix := dataPath + "/" + strconv.Itoa(c.node.ID)
		// The runtime asks again on each input: the answer is the one to
		// the request with every filter entered.
		order, want := orderOf(c, filters)
		resp, err := page.Expect(func(method, u string) bool {
			return method == "GET" && urlPath(u) == suffix && withArgs(u, filters) && (order == "" || argIs(u, order, want))
		}, func() error { return d.enter(page, c, filters) })
		if err != nil {
			return nil, "filters: " + err.Error(), nil
		}
		b, err := resp.Body()
		if err != nil {
			return nil, "", err
		}
		var one struct {
			Data   json.RawMessage   `json:"data"`
			Errors []json.RawMessage `json:"errors"`
		}
		if err := json.Unmarshal(b, &one); err != nil {
			return nil, "", err
		}
		data, ns.Errors = one.Data, one.Errors
	}
	st := d.h.NewStep()
	for _, raw := range ns.Errors {
		be, err := d.h.DecodeError(raw)
		if err != nil {
			return nil, "", err
		}
		st.Errors = append(st.Errors, be)
	}
	if len(st.Errors) > 0 || len(data) == 0 {
		return st, "", nil
	}
	if st.Result, err = d.h.DecodeJSON(st.Arena, *s.mi.Result, data); err != nil {
		return nil, "", fmt.Errorf("result: %w", err)
	}
	if err := resultShown(page, c.place.Name, 2*time.Second); err != nil {
		return nil, "", err
	}
	return st, "", nil
}

// resultShown waits until the place shows its result: after the filters
// are entered the answer is in, but the screen draws it a moment later (a
// table whose filter has no first value shows nothing until it does).
func resultShown(page Page, place string, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		v, err := page.Value(At("result:" + place))
		if err != nil {
			return fmt.Errorf("result %s is not shown in the UI: %w", place, err)
		}
		if v != "" {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("result %s is not shown in the UI", place)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// searched runs a step through a form input's search: it fills the form's
// inputs the search reads with the step's values and opens the input, whose
// primitive runs the search; the answer to the request with every value
// is the step's result.
func (d *Driver) searched(ctx context.Context, page Page, s *step, c cand, path string) (*reasonr.Step, string, error) {
	dataPath := "/app/" + c.app.Name + "/" + c.screen.Name
	sdp, why, err := d.opened(ctx, page, s, c, path)
	if why != "" || err != nil {
		return nil, why, err
	}
	// A form the server hid, or one acting on a card's record the card does
	// not have (an agent's desk for one who is not an agent), is not waited
	// for on the page.
	{
		sd := *sdp
		{
			if ns, ok := sd.Nodes[strconv.Itoa(c.search.node)]; ok && ns.Hidden {
				return nil, "the place is hidden", nil
			}
			if t := c.search.on; t != nil && t.From == reasonr.UIFromData {
				var rec map[string]json.RawMessage
				if ns, ok := sd.Nodes[strconv.Itoa(t.Node)]; ok && len(ns.Data) > 0 {
					_ = json.Unmarshal(ns.Data, &rec)
				}
				if v, ok := rec[t.Field]; !ok || string(v) == "null" {
					return nil, "the place is hidden", nil
				}
			}
		}
	}
	// A form in a row of a list (a row's action) is looked for in the first
	// row; a list without rows has no such form, nothing is waited for.
	var scope *Loc
	if form := c.screen.Node(c.search.node); form != nil {
		if list := rowNode(form); list != 0 {
			listPlace := placeName(c.app, c.screen.Name, list)
			items, err := page.Labels("item:" + listPlace + ":")
			if err != nil {
				return nil, "", err
			}
			if len(items) == 0 {
				return nil, "the place is hidden: the list has no rows", nil
			}
			item := At(items[0])
			scope = &item
		}
	}
	in := func(label string) Loc {
		if scope == nil {
			return At(label)
		}
		return scope.In(label)
	}
	// A form in a sheet opens by its button first.
	input := At(c.search.input)
	open := in("open:" + c.search.form)
	if _, err := page.WaitFor(3*time.Second, false, input, open); err != nil {
		return nil, "the place is hidden", nil
	}
	if !page.Visible(input) && page.Count(open) > 0 {
		if err := page.Click(open); err != nil {
			return nil, "", err
		}
	}
	inputs := map[string]json.RawMessage{}
	asked := map[string]json.RawMessage{}
	typed := ""
	for _, a := range c.node.Bind.Args {
		v, ok := s.args[a.Name]
		if !ok || string(v) == "null" {
			continue
		}
		switch a.From {
		case reasonr.UIFromForm:
			inputs[a.Field] = v
		case reasonr.UIFromProvided: // the text the user types into the picker
			typed = unquote(v)
		default:
			return nil, "the search's " + a.Name + " is not an input", nil
		}
		asked[a.Name] = v
	}
	if err := d.setInputs(page, c.search.form, inputs); err != nil {
		return nil, "inputs: " + err.Error(), nil
	}
	suffix := dataPath + "/" + strconv.Itoa(c.node.ID)
	resp, err := page.Expect(func(method, u string) bool {
		return method == "GET" && urlPath(u) == suffix && searchArgs(u, c.search.param, asked)
	}, func() error {
		if err := page.Click(input); err != nil {
			return fmt.Errorf("click: %w", err)
		}
		if typed == "" {
			return nil
		}
		if err := page.Type(input, typed); err != nil {
			return fmt.Errorf("type %q: %w", typed, err)
		}
		return nil
	})
	if err != nil {
		return nil, "the search: " + err.Error(), nil
	}
	b, err := resp.Body()
	if err != nil {
		return nil, "", err
	}
	var one struct {
		Data   json.RawMessage   `json:"data"`
		Errors []json.RawMessage `json:"errors"`
	}
	if err := json.Unmarshal(b, &one); err != nil {
		return nil, "", err
	}
	st := d.h.NewStep()
	for _, raw := range one.Errors {
		be, err := d.h.DecodeError(raw)
		if err != nil {
			return nil, "", err
		}
		st.Errors = append(st.Errors, be)
	}
	if len(st.Errors) > 0 || len(one.Data) == 0 {
		return st, "", nil
	}
	if st.Result, err = d.h.DecodeJSON(st.Arena, *s.mi.Result, one.Data); err != nil {
		return nil, "", fmt.Errorf("result: %w", err)
	}
	return st, "", nil
}

// searchArgs reports whether a request runs the primitive parameter param
// with every value asked.
func searchArgs(raw, param string, asked map[string]json.RawMessage) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Query().Get("param") != param {
		return false
	}
	var args map[string]json.RawMessage
	if err := json.Unmarshal([]byte(u.Query().Get("args")), &args); err != nil {
		return len(asked) == 0
	}
	for name, want := range asked {
		if v, ok := args[name]; !ok || !jsonEqual(v, want) {
			return false
		}
	}
	return true
}

// filters gives the step's values for the place's filters that differ from
// the defaults.
// callerZone is the zone a step gives a parameter whose default is the
// user's zone: no input sets it, the app sends the device's.
func callerZone(s *step, c cand) (string, bool) {
	for _, a := range c.node.Bind.Args {
		if v, ok := s.args[a.Name]; ok && a.CallerZone {
			var z string
			if json.Unmarshal(v, &z) == nil && z != "" {
				return z, true
			}
		}
	}
	return "", false
}

func (d *Driver) filters(s *step, c cand) map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	for _, a := range c.node.Bind.Args {
		v, ok := s.args[a.Name]
		if !a.Input || !ok || a.CallerZone || (a.Default && jsonEqual(v, a.Value)) {
			continue
		}
		out[a.Name] = v
	}
	return out
}

func (d *Driver) setInputs(page Page, place string, vals map[string]json.RawMessage) error {
	for name, v := range vals {
		label := "input:" + place + "." + name
		if !d.hasInput(page, label) {
			return fmt.Errorf("no input %s", name)
		}
		var x any
		_ = json.Unmarshal(v, &x)
		if err := page.SetInput(label, x); err != nil {
			return err
		}
	}
	return nil
}

// enter enters the step's filters on the place c: the inputs' values,
// then the query's order (its @sorts) as the user chooses it — by a table's
// column header, or by its input where the primitive shows one.
func (d *Driver) enter(page Page, c cand, vals map[string]json.RawMessage) error {
	order, want := orderOf(c, vals)
	inputs := map[string]json.RawMessage{}
	for name, v := range vals {
		if name != order {
			inputs[name] = v
		}
	}
	if err := d.setInputs(page, c.place.Name, inputs); err != nil {
		return err
	}
	if order == "" {
		return nil
	}
	return d.chooseOrder(page, c.place.Name, order, want)
}

// orderOf is the filter of vals that chooses the query's order of the
// place c, with the step's value: "" — the step keeps the order.
func orderOf(c cand, vals map[string]json.RawMessage) (string, json.RawMessage) {
	for _, a := range c.node.Bind.Args {
		if v, ok := vals[a.Name]; ok && a.Sort {
			return a.Name, v
		}
	}
	return "", nil
}

// chooseOrder chooses the order want of the place's query, the value of
// its parameter name. A column's header (sort:<place>.<field>) shows the
// order named as its field and <field>Desc: each press goes on to the next
// of them, then to none, and the header's value is the order it shows.
func (d *Driver) chooseOrder(page Page, place, name string, want json.RawMessage) error {
	var order string
	if err := json.Unmarshal(want, &order); err != nil {
		return fmt.Errorf("the order %s: %w", want, err)
	}
	locs := []Loc{At("sort:" + place + "." + order)}
	if field, ok := strings.CutSuffix(order, "Desc"); ok && field != "" {
		locs = append(locs, At("sort:"+place+"."+field))
	}
	input := At("input:" + place + "." + name)
	locs = append(locs, input)
	i, err := page.WaitFor(d.r.Timeout, true, locs...)
	if err != nil {
		return fmt.Errorf("no input %s: no column header chooses the order %s", name, order)
	}
	if locs[i] == input {
		return d.setInputs(page, place, map[string]json.RawMessage{name: want})
	}
	head := locs[i]
	for range 3 {
		shown, err := page.Value(head)
		if err != nil {
			return err
		}
		if jsonEqual(json.RawMessage(shown), want) {
			return nil
		}
		if err := page.Click(head); err != nil {
			return err
		}
		for end := time.Now().Add(d.r.Timeout); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
			if now, err := page.Value(head); err != nil || now != shown {
				break
			}
		}
	}
	if shown, err := page.Value(head); err == nil && jsonEqual(json.RawMessage(shown), want) {
		return nil
	}
	return fmt.Errorf("the header %s does not choose the order %s", head.Label, order)
}

// argIs reports whether a place query's request gives the argument name
// the value want.
func argIs(raw, name string, want json.RawMessage) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	var args map[string]json.RawMessage
	if err := json.Unmarshal([]byte(u.Query().Get("args")), &args); err != nil {
		return false
	}
	return jsonEqual(args[name], want)
}

// withArgs reports whether a place query's request carries every filter:
// its args are a JSON object, and a primitive's parameter query (param) is
// not the place's.
func withArgs(raw string, filters map[string]json.RawMessage) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Query().Get("param") != "" {
		return false
	}
	var args map[string]json.RawMessage
	if err := json.Unmarshal([]byte(u.Query().Get("args")), &args); err != nil {
		return len(filters) == 0
	}
	for name := range filters {
		if v, ok := args[name]; !ok || string(v) == "null" {
			return false
		}
	}
	return true
}

// sameParams reports whether a screen data request carries the screen's
// parameters: a walk may show the screen before with others (a list that
// opens its own screen with a row's identifier).
func sameParams(raw string, q url.Values) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	got := u.Query()
	for k := range q {
		if k == "_after" {
			continue
		}
		g := got.Get(k)
		if g == "" || g != norm(json.RawMessage(q.Get(k))) && norm(json.RawMessage(g)) != norm(json.RawMessage(q.Get(k))) {
			return false
		}
	}
	return true
}

func urlPath(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	return u.Path
}

func unquote(b json.RawMessage) string {
	var s string
	if json.Unmarshal(b, &s) == nil {
		return s
	}
	return string(b)
}

func jsonEqual(a json.RawMessage, b json.RawMessage) bool {
	var x, y any
	if json.Unmarshal(a, &x) != nil || json.Unmarshal(b, &y) != nil {
		return false
	}
	xa, _ := json.Marshal(x)
	ya, _ := json.Marshal(y)
	return string(xa) == string(ya)
}

// entityName is the entity name of a type: Ordering.Order, whose Id is written Ordering.Order.Id.
func entityName(ti *reasonr.TypeInfo) string { return ti.Name }

// keyField is a field of a composite key in canonical JSON, or nil.
func keyField(key json.RawMessage, name string) json.RawMessage {
	var fields map[string]json.RawMessage
	if json.Unmarshal(key, &fields) != nil {
		return nil
	}
	return fields[name]
}
