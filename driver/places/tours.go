package places

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
	"github.com/reasonr-lang/reasonr-engine/kind"
)

// TourPage is a page the tours play on (compiler plan 0059, R6): the text
// a label shows, and the news of a place's command for a step the player
// cannot act — a form whose inputs a person fills.
type TourPage interface {
	Page
	// Text is the text the location's element shows.
	Text(l Loc) (string, error)
	// Signal tells the app that the command at the node of the screen ran.
	Signal(app, screen string, node int) error
}

// Tours plays the tours of the model's apps on one platform.
type Tours struct {
	UI     *reasonr.UI
	Schema *reasonr.Schema
	API    kind.TestAPIFactory
	// Open signs in on a new page; Platform is the apps' (web, mobile):
	// a tour of an app that is not for it is left alone.
	Open     func(ctx context.Context, s Session) (Page, error)
	Platform string
	// Training: a tour that acts plays in a training tenant, which the app
	// shows (the web's banner).
	Training bool
	// Highlight: a step's node is lit (the web's highlight).
	Highlight bool
	Timeout   time.Duration
	Out       io.Writer
	// Artifacts is the directory of a failed tour's screenshot; "" — none.
	Artifacts string
}

// Play plays every tour: signed in with the tour's first role in an
// ephemeral tenant, each step's text must show, its node must light, and
// Next must lead on; a step that acts presses its place's submit, and when
// the command does not run that way (its inputs are a person's) the app
// hears of it as if it had; the tour must end and the app come back home.
// The problems are written to Out; their number and the tours played are
// returned.
func (ts Tours) Play(ctx context.Context) (problems, played int) {
	fail := func(t reasonr.UITour, step int, format string, args ...any) {
		problems++
		where := t.Name
		if step > 0 {
			where = fmt.Sprintf("%s, step %d", t.Name, step)
		}
		fmt.Fprintf(ts.Out, "tour %s: %s\n", where, fmt.Sprintf(format, args...))
	}
	for _, t := range ts.UI.Tours {
		if app := ts.UI.App(t.App); app == nil || !slices.Contains(app.Platforms, ts.Platform) && !(ts.Platform == "web" && len(app.Platforms) == 0) {
			continue
		}
		played++
		if msg, step := ts.play(ctx, t); msg != "" {
			fail(t, step, "%s", msg)
		}
	}
	return problems, played
}

// play plays one tour: "" — it played; else what went wrong, at the step.
func (ts Tours) play(ctx context.Context, t reasonr.UITour) (string, int) {
	h, err := ts.API(ctx)
	if err != nil {
		return "a test tenant: " + err.Error(), 0
	}
	defer func() { _ = h.Close(context.WithoutCancel(ctx)) }()
	a := reasonr.NewArena()
	caller := reasonr.Caller{Kind: reasonr.CallerUser, Roles: []string{"admin"}}
	if len(t.Roles) > 0 {
		// The tour's first role plays it: an actor type as one of its kind.
		r := t.Roles[0]
		if ti := ts.Schema.Lookup(r); ti != nil {
			caller = reasonr.Caller{Kind: reasonr.CallerUser, Actor: ti.Ref, Subject: reasonr.ID(ti.Ref, reasonr.UUID([16]byte{0x70, 0x75}))}
		} else {
			caller = reasonr.Caller{Kind: reasonr.CallerUser, Roles: []string{r}}
		}
	}
	auth, err := h.Auth(a, caller)
	if err != nil {
		return "signing in: " + err.Error(), 0
	}
	pg, err := ts.Open(ctx, Session{Authorization: auth, Label: strings.Join(t.Roles, ", ")})
	if err != nil {
		return "a page: " + err.Error(), 0
	}
	defer pg.Close()
	p, ok := pg.(TourPage)
	if !ok {
		return "the " + ts.Platform + " driver plays no tours", 0
	}
	msg, step := ts.steps(p, t)
	if msg != "" && ts.Artifacts != "" {
		file := filepath.Join(ts.Artifacts, "tour-"+t.Name+".png")
		if err := os.MkdirAll(ts.Artifacts, 0o755); err == nil && p.Screenshot(file) == nil {
			msg += " (" + file + ")"
		}
	}
	return msg, step
}

// steps plays a tour's steps on its page.
func (ts Tours) steps(p TourPage, t reasonr.UITour) (string, int) {
	if err := p.Goto("/ui/" + t.App); err != nil {
		return "opening the app: " + err.Error(), 0
	}
	if !t.First {
		// Not started by a first visit: from the help menu.
		if err := p.Click(Loc{Label: "help"}); err != nil {
			return "the help menu: " + err.Error(), 0
		}
		if err := p.Click(Loc{Label: "help:tour:" + t.Name}); err != nil {
			return "the help menu has no tour: " + err.Error(), 0
		}
	}
	if _, err := p.WaitFor(ts.Timeout, false, Loc{Label: "tour:step"}); err != nil {
		return "it does not start: " + err.Error(), 0
	}
	acts := slices.ContainsFunc(t.Steps, func(s reasonr.UITourStep) bool { return s.Do })
	if acts && ts.Training {
		// A tour that acts plays in a training tenant (compiler plan
		// 0059, R3): the app says so while it lasts.
		if _, err := p.WaitFor(ts.Timeout, false, Loc{Label: "training"}); err != nil {
			return "it acts, but the app is not in a training tenant: " + err.Error(), 0
		}
	}
	var acted, signalled []string
	for i, st := range t.Steps {
		if shown, err := ts.waitText(p, st.Text); err != nil {
			return fmt.Sprintf("its text does not show (%q shown): %v", shown, err), i + 1
		}
		if ts.Highlight && (st.Place != "" || st.Field != "") {
			if _, err := p.WaitFor(ts.Timeout, false, Loc{Label: "tour:highlight"}); err != nil {
				return fmt.Sprintf("its node (%s%s) is not on the screen for %s", st.Place, st.Field, strings.Join(t.Roles, ", ")), i + 1
			}
		}
		if st.Do {
			how, err := ts.act(p, t, st)
			if err != nil {
				return err.Error(), i + 1
			}
			if how == "acted" {
				acted = append(acted, fmt.Sprint(i+1))
			} else {
				signalled = append(signalled, fmt.Sprint(i+1))
			}
		}
		if err := p.Click(Loc{Label: "tour:next"}); err != nil {
			return "Next: " + err.Error(), i + 1
		}
	}
	// The end: its panel goes — another tour a first visit starts may
	// follow —, the app is home again.
	mine := func() bool {
		if p.Count(Loc{Label: "tour:step"}) == 0 {
			return false
		}
		s, err := p.Text(Loc{Label: "tour:text"})
		s = strings.TrimSpace(s)
		return err != nil || slices.ContainsFunc(t.Steps, func(st reasonr.UITourStep) bool { return s == st.Text || s == st.Then })
	}
	deadline := time.Now().Add(ts.Timeout)
	for mine() || ts.Training && acts && p.Count(Loc{Label: "training"}) > 0 {
		if time.Now().After(deadline) {
			return "its end does not bring the app back", len(t.Steps)
		}
		time.Sleep(100 * time.Millisecond)
	}
	note := ""
	if len(acted) > 0 {
		note += "; step " + strings.Join(acted, ", ") + " acted"
	}
	if len(signalled) > 0 {
		note += "; step " + strings.Join(signalled, ", ") + " needs a person's input: its command taken as run"
	}
	where := ""
	if acts && ts.Training {
		where = " in a training tenant"
	}
	fmt.Fprintf(ts.Out, "tour %s: played to its end%s%s\n", t.Name, where, note)
	return "", 0
}

// act runs a do step's command: its place's submit, else its button; when
// that does not run it (a person's inputs), the app hears it ran. It waits
// for the step's then text, or for Next.
func (ts Tours) act(p TourPage, t reasonr.UITour, st reasonr.UITourStep) (string, error) {
	ran := func(wait time.Duration) bool {
		deadline := time.Now().Add(wait)
		for {
			if st.Then != "" {
				if s, err := p.Text(Loc{Label: "tour:text"}); err == nil && strings.TrimSpace(s) == st.Then {
					return true
				}
			} else if p.Count(Loc{Label: "tour:step"}) > 0 && p.Visible(Loc{Label: "tour:next"}) && ts.enabled(p) {
				return true
			}
			if time.Now().After(deadline) {
				return false
			}
			time.Sleep(100 * time.Millisecond)
		}
	}
	if st.Place != "" {
		for _, l := range []Loc{{Label: "submit:" + st.Place}, {Label: "place:" + st.Place}} {
			if p.Count(l) > 0 && p.Visible(l) {
				if err := p.Click(l); err == nil && ran(ts.Timeout/3) {
					return "acted", nil
				}
				break
			}
		}
	}
	if err := p.Signal(t.App, st.Screen, st.Node); err != nil {
		return "", fmt.Errorf("telling the app its command ran: %v", err)
	}
	if !ran(ts.Timeout) {
		return "", fmt.Errorf("it does not go on once its command ran")
	}
	return "signalled", nil
}

// enabled reports whether Next may be pressed: a page that tells
// (Enabled) says so; one that does not is taken as yes.
func (ts Tours) enabled(p TourPage) bool {
	if e, ok := p.(interface{ Enabled(Loc) bool }); ok {
		return e.Enabled(Loc{Label: "tour:next"})
	}
	return true
}

// waitText waits until the step's text shows; it returns the text last seen.
func (ts Tours) waitText(p TourPage, want string) (string, error) {
	deadline := time.Now().Add(ts.Timeout)
	last := ""
	for {
		if s, err := p.Text(Loc{Label: "tour:text"}); err == nil {
			last = strings.TrimSpace(s)
			if last == want {
				return last, nil
			}
		}
		if time.Now().After(deadline) {
			return last, fmt.Errorf("timed out after %s", ts.Timeout)
		}
		time.Sleep(100 * time.Millisecond)
	}
}
