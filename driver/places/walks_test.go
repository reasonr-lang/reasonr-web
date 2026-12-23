package places

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
)

// TestWalksEveryWayToARecord: two lists that open the same record are two
// walks to it, so a rerun may take the one the first run did not.
func TestWalksEveryWayToARecord(t *testing.T) {
	dir := t.TempDir()
	src := `role admin

aggregate Note
  id uuid
  text string

  @create
  command(admin) Write(body string)
    written(body: body)

  event written(body string)
    text = body

  query(admin) Notes() list<NoteRow>
    return [Note].limit(10).select(NoteRow(noteId: id, text: text))

  query(admin) Recent() list<NoteRow>
    return [Note].limit(10).select(NoteRow(noteId: id, text: text))

  query(admin) Card(noteId Note.Id) NoteRow
    let n = [noteId]
    return NoteRow(noteId: noteId, text: n?.text ?? "")

value NoteRow
  noteId Note.Id
  text string

@title("Notes")
screen Notes
  List(Note.Notes, onOpen: NotePage)
    text
  List(Note.Recent, onOpen: NotePage)
    text

@title("Note")
screen NotePage(noteId Note.Id)
  Card(Note.Card)
    text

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
	notes := ui.Screen("Notes")
	if notes == nil {
		t.Fatal("no screen Notes")
	}
	// The screen data: both lists hold the note n1.
	rows, _ := json.Marshal([]map[string]string{{"noteId": "n1", "text": "Hi"}})
	nodes := map[string]any{}
	var lists func([]reasonr.UINode)
	lists = func(ns []reasonr.UINode) {
		for _, n := range ns {
			if n.Bind != nil && !n.Bind.Command {
				nodes[strconv.Itoa(n.ID)] = map[string]any{"data": json.RawMessage(rows)}
			}
			lists(n.Children)
		}
	}
	lists(notes.Nodes)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/Notes"):
			_ = json.NewEncoder(w).Encode(map[string]any{"nodes": nodes})
		default:
			_ = json.NewEncoder(w).Encode(map[string]any{"states": map[string]any{}, "nodes": map[string]any{}})
		}
	}))
	defer api.Close()
	r := &Runner{Schema: m.Schema(), UI: ui, URL: api.URL}
	r.Start()
	d := &Driver{r: r}
	page := ui.Screen("NotePage")
	var c cand
	for i := range ui.Apps[0].Places {
		if p := ui.Apps[0].Places[i]; p.Screen == page.Name {
			c = cand{app: &ui.Apps[0], place: p, screen: page, node: page.Node(p.Node)}
		}
	}
	walks, err := d.walks(context.Background(), &step{}, c, map[string]json.RawMessage{"noteId": json.RawMessage(`"n1"`)}, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(walks) != 2 {
		t.Fatalf("walks to the note: %d, want 2 (%v)", len(walks), walks)
	}
}
