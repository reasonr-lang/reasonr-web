package places

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
)

// A UI test reaches a place as a person does (compiler plan 0067): from
// the app's start through the transitions of the app's graph — the menu,
// a link, a row opened, a section's tab — the data deciding which can be
// taken. The driver finds the walks with the engine's screen data, as the
// caller of the step, takes one by the step's place in the sources, and
// presses its transitions; a control that hides a label (a "⋯" menu, a
// closed group, a wizard's Next) is pressed first.

// hop is a transition taken: in a row of a list (row, the list's place)
// when it stands in one.
type hop struct {
	edge reasonr.UIEdge
	row  string
	list string
}

// walk is the transitions from the app's start to a screen.
type walk []hop

// names are the transitions of a walk by their names.
func (w walk) names() []string {
	var out []string
	for _, h := range w {
		out = append(out, h.edge.Name)
	}
	return out
}

func (w walk) has(edge string) bool { return slices.Contains(w.names(), edge) }

// Limits of the search for walks: hops in one, screens read, walks found.
const (
	maxHops   = 6
	maxStates = 300
	maxWalks  = 16
	maxRows   = 30
)

// graphOf is an app's transitions and the screens that lead to each
// screen; the runner keeps them.
type graphOf struct {
	edges []reasonr.UIEdge
	from  map[string][]reasonr.UIEdge
	leads map[string]map[string]bool // screen → the screens a walk from which may reach it
}

func (r *Runner) graph(app string) *graphOf {
	r.mu.Lock()
	defer r.mu.Unlock()
	if g := r.graphs[app]; g != nil {
		return g
	}
	g := &graphOf{edges: r.UI.Graph(app), from: map[string][]reasonr.UIEdge{}, leads: map[string]map[string]bool{}}
	back := map[string][]string{}
	for _, e := range g.edges {
		g.from[e.From] = append(g.from[e.From], e)
		back[e.To] = append(back[e.To], e.From)
	}
	for _, s := range append(append([]string{}, r.UI.App(app).Screens...), "") {
		seen := map[string]bool{s: true}
		queue := []string{s}
		for len(queue) > 0 {
			x := queue[0]
			queue = queue[1:]
			for _, f := range back[x] {
				if !seen[f] {
					seen[f] = true
					queue = append(queue, f)
				}
			}
		}
		g.leads[s] = seen
	}
	if r.graphs == nil {
		r.graphs = map[string]*graphOf{}
	}
	r.graphs[app] = g
	return g
}

// state is a screen with its parameters on the way, and the walk to it.
type state struct {
	screen string
	params map[string]json.RawMessage
	path   walk
}

func (s state) key() string {
	keys := make([]string, 0, len(s.params))
	for k := range s.params {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	b.WriteString(s.screen)
	for _, k := range keys {
		b.WriteString("&" + k + "=" + norm(s.params[k]))
	}
	return b.String()
}

// norm is a value as a screen's parameter compares: a string's text, else the JSON.
func norm(raw json.RawMessage) string {
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var buf bytes.Buffer
	if json.Compact(&buf, raw) == nil {
		return buf.String()
	}
	return string(raw)
}

// appStates is the manifest's states of the app's root layout: the menu
// items the caller sees, a section's members.
type appStates struct {
	States map[string]struct {
		Hidden  bool   `json:"hidden"`
		Members []bool `json:"members"`
	} `json:"states"`
}

// walks are the walks to the screen of c with the parameters want, shortest first.
func (d *Driver) walks(ctx context.Context, s *step, c cand, want map[string]json.RawMessage, mustHold string, data []reasonr.UIArg) ([]walk, error) {
	g := d.r.graph(c.app.Name)
	leads := g.leads[c.screen.Name]
	var root appStates
	if err := d.get(ctx, s, "/app/"+url.PathEscape(c.app.Name), &root); err != nil {
		return nil, err
	}
	datas := map[string]*screenData{}
	queue := []state{{screen: "", params: map[string]json.RawMessage{}}}
	seen := map[string]bool{queue[0].key(): true}
	var out []walk
	reads := 0
	for len(queue) > 0 && len(out) < maxWalks {
		st := queue[0]
		queue = queue[1:]
		if len(st.path) >= maxHops {
			continue
		}
		var sd *screenData
		var view *reasonr.UIScreen
		if st.screen != "" {
			view = d.r.UI.Screen(st.screen)
			k := st.key()
			if sd = datas[k]; sd == nil {
				if reads++; reads > maxStates {
					break
				}
				sd = &screenData{}
				q := url.Values{}
				for name, v := range st.params {
					q.Set(name, norm(v))
				}
				if err := d.get(ctx, s, "/app/"+url.PathEscape(c.app.Name)+"/"+url.PathEscape(st.screen)+"?"+q.Encode(), sd); err != nil {
					debugf("walk: %s: %v", st.screen, err)
					continue // the caller may not open it
				}
				datas[k] = sd
			}
		}
		for _, e := range g.from[st.screen] {
			if !leads[e.To] {
				continue
			}
			debugf("walk: %s → %s (%s) at %v", st.screen, e.To, e.Kind, st.params)
			to := e.To
			node := nodeOf(d.r.UI, c.app, st.screen, e.Node)
			// Hidden by access or a condition: the root's in the manifest, a screen's in its data.
			if st.screen == "" {
				if ns, ok := root.States[strconv.Itoa(e.Node)]; ok && ns.Hidden {
					continue
				}
			} else if sd != nil && view != nil && hiddenIn(sd, view, e.Node) {
				continue
			}
			// A section's tab, or an item that opens a section: the members the caller sees.
			if node != nil && node.Section != nil {
				var vis []bool
				if st.screen == "" {
					vis = root.States[strconv.Itoa(e.Node)].Members
				} else if sd != nil {
					vis = sd.Nodes[strconv.Itoa(e.Node)].Members
				}
				if e.Kind == reasonr.UIEdgeSection {
					if i := memberIndex(node.Section, e.To); i >= 0 && i < len(vis) && !vis[i] {
						debugf("walk: %s is not seen (%v)", e.To, vis)
						continue
					}
				} else if first := firstSeen(node.Section, vis); first != "" {
					to = first // the runtime opens the first member the caller sees
				}
			}
			next := func(row map[string]json.RawMessage, rowID string) {
				params := map[string]json.RawMessage{}
				for _, a := range e.Args {
					v, ok := argValue(a, st.params, sd, row, s.me)
					if !ok {
						debugf("walk: %s → %s: no %s (%s %s)", st.screen, e.To, a.Name, a.From, a.Field)
						if !strings.HasSuffix(a.Type, "?") {
							return
						}
						continue
					}
					params[a.Name] = v
				}
				// A parameter named as one the place wants passes on by its
				// name: a walk with another value of it leads to another record.
				// A screen that opens records of its own kind (a chat's
				// background topics) leads from another record to the one
				// wanted: it is not cut off.
				for k, v := range want {
					if to == c.screen.Name && selfLeads(g, to) {
						break
					}
					if got, ok := params[k]; ok && norm(got) != norm(v) {
						debugf("walk: %s → %s: %s is %s", st.screen, e.To, k, got)
						return
					}
				}
				h := hop{edge: e, row: rowID}
				h.edge.To = to
				if e.Row != 0 {
					h.list = placeName(c.app, st.screen, e.Row)
				}
				ns := state{screen: to, params: params, path: append(append(walk{}, st.path...), h)}
				// Every walk to the place's screen counts, not only the first
				// one to its state: a rerun takes another (plan 0067).
				if to == c.screen.Name && matches(params, want) {
					if (mustHold == "" || d.holdsRow(ctx, s, c, params, mustHold)) && (len(data) == 0 || d.holdsData(ctx, s, c, params, data)) {
						out = append(out, ns.path)
					}
					return
				}
				if seen[ns.key()] {
					return
				}
				seen[ns.key()] = true
				debugf("walk: reached %s %v, want %s %v", to, params, c.screen.Name, want)
				queue = append(queue, ns)
			}
			if e.Row == 0 {
				next(nil, "")
				continue
			}
			if sd == nil {
				continue
			}
			list := sd.Nodes[strconv.Itoa(e.Row)]
			rows := rowsOf(list.Data)
			debugf("walk: %s node %d: %d rows, %d errors, pending %v", st.screen, e.Row, len(rows), len(list.Errors), list.Pending)
			for i, raw := range rows {
				if i >= maxRows {
					break
				}
				if vis := list.Rows[strconv.Itoa(e.Node)]; e.Node != e.Row && i < len(vis) && !vis[i] {
					debugf("walk: %s row %d: node %d hidden", st.screen, i, e.Node)
					continue
				}
				var row map[string]json.RawMessage
				if json.Unmarshal(raw, &row) != nil {
					continue
				}
				next(row, rowKey(raw))
			}
		}
	}
	return out, nil
}

// selfLeads reports whether a screen has a transition to itself.
func selfLeads(g *graphOf, screen string) bool {
	for _, e := range g.from[screen] {
		if e.To == screen {
			return true
		}
	}
	return false
}

// holdsRow reports whether the place's screen with these parameters shows
// the row in the list the place stands in.
func (d *Driver) holdsRow(ctx context.Context, s *step, c cand, params map[string]json.RawMessage, row string) bool {
	q := url.Values{}
	for name, v := range params {
		q.Set(name, norm(v))
	}
	var sd screenData
	if d.get(ctx, s, c.dataPath()+"?"+q.Encode(), &sd) != nil {
		return false
	}
	for _, raw := range rowsOf(sd.Nodes[strconv.Itoa(rowNode(c.node))].Data) {
		if rowKey(raw) == row {
			return true
		}
	}
	return false
}

// holdsData reports whether the place's screen with these parameters shows
// the record whose fields are the step's values of the arguments.
func (d *Driver) holdsData(ctx context.Context, s *step, c cand, params map[string]json.RawMessage, data []reasonr.UIArg) bool {
	q := url.Values{}
	for name, v := range params {
		q.Set(name, norm(v))
	}
	var sd screenData
	if d.get(ctx, s, c.dataPath()+"?"+q.Encode(), &sd) != nil {
		return false
	}
	for _, a := range data {
		v, ok := argValue(a, params, &sd, nil, s.me)
		if !ok || norm(v) != norm(s.args[a.Name]) {
			debugf("walk: %s %v: %s is %s (node %d field %s), want %s", c.screen.Name, params, a.Name, v, a.Node, a.Field, s.args[a.Name])
			return false
		}
	}
	return true
}

// debugf writes the search's steps when REASONR_WALK_DEBUG is set.
func debugf(format string, args ...any) {
	if os.Getenv("REASONR_WALK_DEBUG") != "" {
		fmt.Fprintf(os.Stderr, format+"\n", args...)
	}
}

// matches reports whether a screen's parameters are the ones wanted.
func matches(got, want map[string]json.RawMessage) bool {
	for k, v := range want {
		g, ok := got[k]
		if !ok || norm(g) != norm(v) {
			return false
		}
	}
	return true
}

// argValue is the value of a transition's argument on a screen with its
// parameters, its data and a row; ok false — none can be told.
func argValue(a reasonr.UIArg, params map[string]json.RawMessage, sd *screenData, row map[string]json.RawMessage, me string) (json.RawMessage, bool) {
	switch a.From {
	case reasonr.UIFromParam:
		v, ok := params[cmpOr(a.Field, a.Name)]
		return v, ok && string(v) != "null"
	case reasonr.UIFromRow, reasonr.UIFromEvent:
		v, ok := row[cmpOr(a.Field, a.Name)]
		return v, ok && string(v) != "null"
	case reasonr.UIFromData:
		if sd == nil {
			return nil, false
		}
		var rec map[string]json.RawMessage
		if ns, ok := sd.Nodes[strconv.Itoa(a.Node)]; ok && len(ns.Data) > 0 {
			_ = json.Unmarshal(ns.Data, &rec)
		}
		v, ok := rec[cmpOr(a.Field, a.Name)]
		return v, ok && string(v) != "null"
	case reasonr.UIFromMe:
		if me == "" {
			return nil, false
		}
		b, _ := json.Marshal(me)
		return b, true
	case reasonr.UIFromExpr:
		if a.Expr != nil && a.Expr.Func == "" && len(a.Expr.Value) > 0 {
			return a.Expr.Value, true
		}
	}
	return nil, false
}

func cmpOr(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

// rowsOf are the rows of a list's data: a list, or a page's items.
func rowsOf(data json.RawMessage) []json.RawMessage {
	var list []json.RawMessage
	if json.Unmarshal(data, &list) == nil {
		return list
	}
	var page struct {
		Items []json.RawMessage `json:"items"`
	}
	_ = json.Unmarshal(data, &page)
	return page.Items
}

// rowKey is a row's identifier as the runtime labels its item: the first
// field named id or ending in Id; a composite one in its JSON.
func rowKey(raw json.RawMessage) string {
	dec := json.NewDecoder(bytes.NewReader(raw))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return ""
	}
	for dec.More() {
		t, err := dec.Token()
		if err != nil {
			return ""
		}
		k, _ := t.(string)
		var v json.RawMessage
		if dec.Decode(&v) != nil {
			return ""
		}
		if k == "id" || strings.HasSuffix(k, "Id") {
			var s string
			if json.Unmarshal(v, &s) == nil {
				return s
			}
			if string(v) == "null" {
				return "null"
			}
			var buf bytes.Buffer
			_ = json.Compact(&buf, v)
			return buf.String()
		}
	}
	return ""
}

func memberIndex(sec *reasonr.UISection, screen string) int {
	for i, m := range sec.Members {
		if m.Screen == screen {
			return i
		}
	}
	return -1
}

// firstSeen is a section's first member the caller sees; "" — all are seen as far as known.
func firstSeen(sec *reasonr.UISection, vis []bool) string {
	for i, m := range sec.Members {
		if i >= len(vis) || vis[i] {
			return m.Screen
		}
	}
	return ""
}

// nodeOf is the node of a transition: of the app's root ("") or a screen.
func nodeOf(ui *reasonr.UI, a *reasonr.UIApp, screen string, id int) *reasonr.UINode {
	if screen == "" {
		return findNode(a.Nodes, id)
	}
	if s := ui.Screen(screen); s != nil {
		return s.Node(id)
	}
	return nil
}

func findNode(nodes []reasonr.UINode, id int) *reasonr.UINode {
	for i := range nodes {
		if nodes[i].ID == id {
			return &nodes[i]
		}
		if n := findNode(nodes[i].Children, id); n != nil {
			return n
		}
	}
	return nil
}

// get reads the engine's app API as the step's caller.
func (d *Driver) get(ctx context.Context, s *step, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, "GET", strings.TrimSuffix(d.r.URL, "/")+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", s.auth)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("GET %s: %d", path, resp.StatusCode)
	}
	return json.Unmarshal(body, out)
}

// pick is the walk a step takes: by the step's place in the sources among
// the shortest, so a test walks the same way every time and tests may run
// in parallel; a rerun's transition first (Runner.Reruns).
func pick(walks []walk, key, edge string) walk {
	if edge != "" {
		for _, w := range walks {
			if w.has(edge) {
				return w
			}
		}
	}
	short := len(walks[0])
	var best []walk
	for _, w := range walks {
		if len(w) == short {
			best = append(best, w)
		}
	}
	return best[spread(key, len(best))]
}

// spread is a number below n by a key: the same key, the same number.
func spread(key string, n int) int {
	if n <= 1 {
		return 0
	}
	h := fnv.New32a()
	_, _ = h.Write([]byte(key))
	return int(h.Sum32() % uint32(n))
}

// errUnreachable: the place is in the data, but no transition leads to it.
var errUnreachable = errors.New("unreachable")

// follow presses a walk's transitions from the app's start.
func (d *Driver) follow(page Page, a *reasonr.UIApp, w walk) error {
	if err := page.Goto("/ui/" + url.PathEscape(a.Name)); err != nil {
		return err
	}
	for i, h := range w {
		if h.edge.Kind == reasonr.UIEdgeEmbed {
			continue // shown in place: nothing to press
		}
		loc := At(h.edge.Label)
		if h.edge.Row != 0 {
			item := At("item:" + h.list + ":" + h.row)
			if ok, err := d.findRow(page, h.list, h.row); err != nil || !ok {
				return fmt.Errorf("%s: no row %s", h.edge.Name, h.row)
			}
			if h.edge.Kind == reasonr.UIEdgeOpen {
				loc = item
			} else {
				loc = item.In(h.edge.Label)
			}
		}
		if err := d.reveal(page, loc); err != nil {
			return fmt.Errorf("%s: %w", h.edge.Name, err)
		}
		if err := page.Click(loc); err != nil {
			return fmt.Errorf("%s: %w", h.edge.Name, err)
		}
		to := h.edge.To
		// An embedded screen after it shows in the screen it opens.
		if i+1 < len(w) && w[i+1].edge.Kind == reasonr.UIEdgeEmbed {
			to = w[i+1].edge.From
		}
		if _, err := page.WaitFor(d.r.timeout(), true, At("screen:"+a.Name+"."+to), At("problem")); err != nil {
			return fmt.Errorf("%s: the transition does not open %s", h.edge.Name, to)
		}
	}
	return nil
}

// findRow waits for a list's row, pressing more: until it shows.
func (d *Driver) findRow(page Page, list, id string) (bool, error) {
	item := At("item:" + list + ":" + id)
	_, _ = page.WaitFor(d.r.timeout(), true, item, At("more:"+list))
	for i := 0; ; i++ {
		if page.Count(item) > 0 {
			return true, nil
		}
		more := At("more:" + list)
		if page.Count(more) == 0 || i > 50 {
			return false, nil
		}
		rows := "item:" + list + ":"
		before, err := page.Labels(rows)
		if err != nil {
			return false, err
		}
		if err := page.Click(more); err != nil {
			return false, err
		}
		if !changed(page, rows, before, d.r.timeout()) {
			return false, nil
		}
	}
}

// errNotShown: the page neither shows a label nor holds it.
var errNotShown = errors.New("the page neither shows nor holds it")

// reveal makes a location's element shown: pressing the shown controls
// that hold its label (rr.holds), a holder inside a holder too, up to a
// depth of four.
func (d *Driver) reveal(page Page, l Loc) error {
	label := l.Label
	for depth := 0; depth <= 4; depth++ {
		if page.Count(l) > 0 && page.Visible(l) {
			return nil
		}
		h := Loc{Holds: label, Visible: true, Within: l.Within}
		if page.Count(h) == 0 {
			h = HolderOf(label)
		}
		if page.Count(h) == 0 {
			if depth == 0 {
				// The element may still be on its way.
				if _, err := page.WaitFor(d.r.timeout(), false, l, HolderOf(label)); err == nil {
					continue
				}
			}
			return fmt.Errorf("%s: %w", l, errNotShown)
		}
		if err := page.Click(h); err != nil {
			return fmt.Errorf("the holder of %s: %w", label, err)
		}
		_, _ = page.WaitFor(time.Second, false, l)
	}
	if page.Count(l) > 0 && page.Visible(l) {
		return nil
	}
	return fmt.Errorf("%s: %w", l, errNotShown)
}
