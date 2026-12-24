package places

import (
	"testing"
	"time"
)

// valuePage answers a place's result empty for its first reads, as a
// screen that draws the answer to the filters a moment after it came.
type valuePage struct {
	Page
	empty int
	reads int
}

func (p *valuePage) Value(Loc) (string, error) {
	p.reads++
	if p.reads <= p.empty {
		return "", nil
	}
	return `{"items":[]}`, nil
}

// TestResultShown: a result drawn late is waited for; one never drawn
// fails once the time is out.
func TestResultShown(t *testing.T) {
	late := &valuePage{empty: 3}
	if err := resultShown(late, "Desk.Inbox:Outcome.Mine", time.Second); err != nil {
		t.Fatalf("a result drawn late: %v", err)
	}
	if late.reads != 4 {
		t.Errorf("reads %d, want 4", late.reads)
	}
	never := &valuePage{empty: 1 << 30}
	if err := resultShown(never, "Desk.Inbox:Outcome.Mine", 50*time.Millisecond); err == nil {
		t.Fatal("a result never drawn is not an error")
	}
}
