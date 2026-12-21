package web

import (
	"context"
	"testing"

	"github.com/reasonr-lang/reasonr-engine/kind"
)

// TestRecordHelpers: a lesson's files, who takes it, its steps' place in
// the model's files, the lessons picked alone.
func TestRecordHelpers(t *testing.T) {
	if s := slug("Taking an order by phone!"); s != "taking-an-order-by-phone" {
		t.Errorf("slug: %q", s)
	}
	for in, want := range map[string]string{"admin": "admin", "Drivers.Driver 84a27d89-a79a": "Driver", "dispatcher, admin": "dispatcher, admin"} {
		if got := whoOf(in); got != want {
			t.Errorf("whoOf(%q) = %q", in, got)
		}
	}
	if !sameFile("src/contexts/A/x.test.rr", "contexts/A/x.test.rr") || sameFile("contexts/A/x.test.rr", "contexts/B/x.test.rr") {
		t.Error("sameFile")
	}
	pick := lessonsOnly()
	tests := []kind.TestEntry{{Name: "a"}, {Name: "b", Lesson: "B"}, {Name: "c"}, {Name: "d", Lesson: "D"}}
	var got []int
	for {
		i, _ := pick(context.Background(), tests)
		if i < 0 {
			break
		}
		got = append(got, i)
	}
	if len(got) != 2 || got[0] != 1 || got[1] != 3 {
		t.Errorf("the lessons picked: %v", got)
	}
	if v := vttTime(3725.25); v != "01:02:05.250" {
		t.Errorf("vttTime: %q", v)
	}
}
