package places

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
)

// TestRouteByAddress: a record no walk reaches (a list keeps it behind its
// filter) is checked on its screen opened by its address, and the place is
// named; a command on it stays not applicable, as its step may expect an
// error the UI keeps a person from making. The acceptance stage of 0.8.1
// found it (the taxi's cancelled order behind the list's status filter).
func TestRouteByAddress(t *testing.T) {
	dir := t.TempDir()
	src := `role admin

aggregate Note
  id uuid
  text string
  pinned bool

  @create
  command(admin) Write(body string)
    written(body: body)

  command(admin) Pin()
    pinnedNow()

  event written(body string)
    text = body

  event pinnedNow()
    pinned = true

  query(admin) Unpinned() list<NoteRow>
    return [Note].where(pinned == false).limit(10).select(NoteRow(noteId: id, text: text))

  query(admin) Card(noteId Note.Id) NoteRow
    let n = [noteId]
    return NoteRow(noteId: noteId, text: n?.text ?? "")

value NoteRow
  noteId Note.Id
  text string

@title("Notes")
screen Notes
  List(Note.Unpinned, onOpen: NotePage)
    text

@title("Note")
screen NotePage(noteId Note.Id)
  Card(Note.Card)
    text
    Actions
      Button(Note.Pin)

@title("Admin") @language(en)
app(admin) Admin
  Menu
    Notes
`
	if err := os.WriteFile(filepath.Join(dir, "notes.rr"), []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	m, err := reasonr.Build(dir, reasonr.Options{Test: true})
	if err != nil {
		t.Fatal(err)
	}
	ui := m.UI()
	// The list holds no row: the note n1 is pinned, so no walk reaches it.
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/Admin") {
			_ = json.NewEncoder(w).Encode(map[string]any{"states": map[string]any{}})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"nodes": map[string]any{}})
	}))
	defer api.Close()
	r := &Runner{Schema: m.Schema(), UI: ui, URL: api.URL}
	r.Start()
	d := &Driver{r: r, h: noAfter{}}
	page := ui.Screen("NotePage")
	ti := m.Schema().Lookup("Note")
	placeOf := func(method string) cand {
		for i := range ui.Apps[0].Places {
			p := ui.Apps[0].Places[i]
			if p.Screen == page.Name && strings.HasSuffix(p.Name, "Note."+method) {
				return cand{app: &ui.Apps[0], place: p, screen: page, node: page.Node(p.Node)}
			}
		}
		t.Fatalf("no place of Note.%s on NotePage", method)
		return cand{}
	}
	n1 := json.RawMessage(`"n1"`)

	check := &step{ti: ti, mi: ti.Method("Card"), args: map[string]json.RawMessage{"noteId": n1}, who: "admin"}
	w, err := d.route(context.Background(), check, placeOf("Card"))
	if err != nil || w != nil {
		t.Fatalf("the check: walk %v, %v; want the address", w, err)
	}
	if c := placeOf("Card"); !r.addressed[c.place.Name] {
		t.Errorf("the place opened by its address is not named: %v", r.addressed)
	}

	command := &step{ti: ti, mi: ti.Method("Pin"), target: n1, args: map[string]json.RawMessage{}, who: "admin"}
	if _, err := d.route(context.Background(), command, placeOf("Pin")); !errors.Is(err, errUnreachable) {
		t.Fatalf("the command: %v, want it not applicable (unreachable)", err)
	}
}
