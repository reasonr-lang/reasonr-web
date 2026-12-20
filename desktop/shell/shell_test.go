package shell

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
)

type fakeDesktop struct {
	notes []Note
	badge int
}

func (d *fakeDesktop) Notify(n Note) error { d.notes = append(d.notes, n); return nil }
func (d *fakeDesktop) Badge(c int) error   { d.badge = c; return nil }

func TestShell(t *testing.T) {
	var down atomic.Bool
	engine := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			hj, _ := w.(http.Hijacker)
			c, _, _ := hj.Hijack()
			c.Close()
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"path":"`+r.URL.Path+`","method":"`+r.Method+`"}`)
	}))
	defer engine.Close()
	u, _ := url.Parse(engine.URL)
	d := &fakeDesktop{}
	var offline []bool
	s := &Shell{Engine: u, App: "Office", Desktop: d, Cache: t.TempDir(), Offline: func(o bool) { offline = append(offline, o) }}
	srv := httptest.NewServer(s)
	defer srv.Close()
	get := func(method, path, auth string) (*http.Response, string) {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(`{"title":"A ride is waiting","link":"/ui/Office/Dispatch.Jobs"}`))
		req.Header.Set("Authorization", auth)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		return resp, string(b)
	}
	if _, body := get("GET", "/app/Office/Dispatch.Jobs", "Test role=dispatcher"); !strings.Contains(body, `"path":"/app/Office/Dispatch.Jobs"`) {
		t.Fatalf("proxied: %s", body)
	}
	if r, _ := get("POST", "/_desktop/notify", ""); r.StatusCode != http.StatusNoContent || len(d.notes) != 1 || d.notes[0].Link != "/ui/Office/Dispatch.Jobs" {
		t.Errorf("notify: %d %+v", r.StatusCode, d.notes)
	}
	if r, _ := get("POST", "/_desktop/badge?count=3", ""); r.StatusCode != http.StatusNoContent || d.badge != 3 {
		t.Errorf("badge: %d %d", r.StatusCode, d.badge)
	}
	down.Store(true)
	r, body := get("GET", "/app/Office/Dispatch.Jobs", "Test role=dispatcher")
	if r.StatusCode != http.StatusOK || r.Header.Get("X-Reasonr-Stale") == "" || !strings.Contains(body, "Dispatch.Jobs") {
		t.Errorf("offline, the screen last read: %d %q %s", r.StatusCode, r.Header.Get("X-Reasonr-Stale"), body)
	}
	if r, _ := get("GET", "/app/Office/Dispatch.Jobs", "Test role=admin"); r.StatusCode == http.StatusOK {
		t.Errorf("another person's screen is not theirs to read offline")
	}
	if r, _ := get("POST", "/app/Office/Dispatch.Jobs/3", "Test role=dispatcher"); r.StatusCode == http.StatusOK {
		t.Errorf("a command offline")
	}
	down.Store(false)
	get("GET", "/app/Office/Dispatch.Jobs", "Test role=dispatcher")
	if len(offline) != 2 || !offline[0] || offline[1] {
		t.Errorf("offline: %v", offline)
	}
	for link, want := range map[string]string{
		"reasonr-office://Dispatch.Job?jobId=j1":       "/ui/Office/Dispatch.Job?jobId=j1",
		"reasonr-office://":                            "/ui/Office/",
		engine.URL + "/ui/Office/Dispatch.Jobs?x=1":    "/ui/Office/Dispatch.Jobs?x=1",
		"https://elsewhere.example/ui/Office/":         "",
		"reasonr-office://Dispatch.Job/../../etc/x":    "",
	} {
		if got := s.DeepLink(link); got != want {
			t.Errorf("%s: %q, want %q", link, got, want)
		}
	}
}
