package places

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
)

// TestSectionTabsCovered: a section's tab is covered once a walk came to
// its member, whichever member its tab was pressed from.
func TestSectionTabsCovered(t *testing.T) {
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

value NoteRow
  noteId Note.Id
  text string

@title("Settings")
section Settings

@title("Notes")
screen Notes in Settings(order: 1)
  List(Note.Notes)
    text

@title("Write")
screen Write in Settings(order: 2)
  Edit(Note.Write)

@title("Admin") @language(en)
app(admin) Admin
  Menu
    Settings
`
	if err := os.WriteFile(filepath.Join(dir, "notes.rr"), []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	m, err := reasonr.Build(dir, reasonr.Options{Test: true})
	if err != nil {
		t.Fatal(err)
	}
	ui := m.UI()
	r := &Runner{Schema: m.Schema(), UI: ui}
	r.Start()
	var toWrite, toNotes, menu reasonr.UIEdge
	for _, e := range ui.Graph("Admin") {
		switch {
		case e.Kind == reasonr.UIEdgeSection && e.To == "Write":
			toWrite = e
		case e.Kind == reasonr.UIEdgeSection && e.To == "Notes":
			toNotes = e
		case e.Kind == reasonr.UIEdgeMenu:
			menu = e
		}
	}
	if toWrite.Name == "" || toNotes.Name == "" || menu.Name == "" {
		t.Fatalf("the graph: %+v", ui.Graph("Admin"))
	}
	// The menu opens the section's first member, its tab leads to the second.
	r.took(reasonr.StepAt{}, nil, nil, walk{{edge: menu}, {edge: toWrite}})
	if got := r.Uncovered(); slices.Contains(got, toNotes.Name) || slices.Contains(got, toWrite.Name) {
		t.Fatalf("a tab of a member come to is uncovered: %v", got)
	}
}
