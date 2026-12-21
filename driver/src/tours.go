package web

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"strings"
	"time"

	"github.com/mxschmitt/playwright-go"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
	"github.com/reasonr-lang/reasonr-engine/kind"

	"github.com/reasonr-lang/reasonr-web/driver/places"
)

// playTours plays every tour of the model's apps in the browser
// (reasonrd test --driver web --tours, compiler plan 0059, R6): signed in
// with the tour's first role in an ephemeral tenant, each step's text must
// show, its node must light, and Next must lead on. A step that acts
// ends the play: its command needs a person (or the training tenant's
// data). The problems are written to w; their number is returned.
func playTours(ctx context.Context, b *browser, ui *reasonr.UI, s *reasonr.Schema, api kind.TestAPIFactory, timeout time.Duration, w io.Writer) int {
	problems := 0
	fail := func(t reasonr.UITour, step int, format string, args ...any) {
		problems++
		where := t.Name
		if step > 0 {
			where = fmt.Sprintf("%s, step %d", t.Name, step)
		}
		fmt.Fprintf(w, "tour %s: %s\n", where, fmt.Sprintf(format, args...))
	}
	for _, t := range ui.Tours {
		h, err := api(ctx)
		if err != nil {
			fail(t, 0, "a test tenant: %v", err)
			continue
		}
		func() {
			defer func() { _ = h.Close(context.WithoutCancel(ctx)) }()
			a := reasonr.NewArena()
			caller := reasonr.Caller{Kind: reasonr.CallerUser, Roles: []string{"admin"}}
			for _, r := range t.Roles {
				if ti := s.Lookup(r); ti != nil {
					caller = reasonr.Caller{Kind: reasonr.CallerUser, Actor: ti.Ref, Subject: reasonr.ID(ti.Ref, reasonr.UUID([16]byte{0x70, 0x75})), Roles: nil}
				} else {
					caller = reasonr.Caller{Kind: reasonr.CallerUser, Roles: []string{r}}
				}
				break
			}
			auth, err := h.Auth(a, caller)
			if err != nil {
				fail(t, 0, "signing in: %v", err)
				return
			}
			pg, err := b.open(ctx, places.Session{Authorization: auth, Label: strings.Join(t.Roles, ", ")})
			if err != nil {
				fail(t, 0, "a page: %v", err)
				return
			}
			p := pg.(*page_)
			defer p.ctx.Close()
			page := p.page
			if _, err := page.Goto("/ui/" + url.PathEscape(t.App)); err != nil {
				fail(t, 0, "opening the app: %v", err)
				return
			}
			step := page.Locator(`[data-rr="tour:step"]`)
			if !t.First {
				// Not started by a first visit: from the help menu.
				if err := page.Locator(`[data-rr="help"]`).Click(); err != nil {
					fail(t, 0, "the help menu: %v", err)
					return
				}
				if err := page.Locator(`[data-rr="help:tour:` + t.Name + `"]`).Click(); err != nil {
					fail(t, 0, "the help menu has no tour: %v", err)
					return
				}
			}
			if err := step.WaitFor(playwright.LocatorWaitForOptions{Timeout: playwright.Float(float64(timeout.Milliseconds()))}); err != nil {
				fail(t, 0, "it does not start: %v", err)
				return
			}
			// A tour that acts plays in a training tenant (compiler plan
			// 0059, R3): the app says so while it lasts.
			for _, st := range t.Steps {
				if st.Do {
					if err := page.Locator(`[data-rr="training"]`).WaitFor(playwright.LocatorWaitForOptions{Timeout: playwright.Float(float64(timeout.Milliseconds()))}); err != nil {
						fail(t, 0, "it acts, but the app is not in a training tenant: %v", err)
						return
					}
					break
				}
			}
			for i, st := range t.Steps {
				text, err := waitText(page.Locator(`[data-rr="tour:text"]`), st.Text, timeout)
				if err != nil {
					fail(t, i+1, "its text does not show (%q shown): %v", text, err)
					return
				}
				if st.Place != "" || st.Field != "" {
					if err := page.Locator(`[data-rr="tour:highlight"]`).WaitFor(playwright.LocatorWaitForOptions{Timeout: playwright.Float(float64(timeout.Milliseconds()))}); err != nil {
						fail(t, i+1, "its node (%s%s) is not on the screen for %s", st.Place, st.Field, strings.Join(t.Roles, ", "))
						return
					}
				}
				if st.Do {
					fmt.Fprintf(w, "tour %s: step %d acts: played up to it, in a training tenant\n", t.Name, i+1)
					return
				}
				if err := page.Locator(`[data-rr="tour:next"]`).Click(); err != nil {
					fail(t, i+1, "Next: %v", err)
					return
				}
			}
		}()
	}
	return problems
}

// waitText waits until l's text is want; it returns the text last seen.
func waitText(l playwright.Locator, want string, timeout time.Duration) (string, error) {
	deadline := time.Now().Add(timeout)
	last := ""
	for {
		if t, err := l.TextContent(playwright.LocatorTextContentOptions{Timeout: playwright.Float(500)}); err == nil {
			last = strings.TrimSpace(t)
			if last == want {
				return last, nil
			}
		}
		if time.Now().After(deadline) {
			return last, fmt.Errorf("timed out after %s", timeout)
		}
		time.Sleep(100 * time.Millisecond)
	}
}
