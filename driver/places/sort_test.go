package places

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"
)

// headerPage is a table whose column headers choose the orders named as
// their fields and <field>Desc: a press goes on to the next, then to none.
type headerPage struct {
	Page
	headers map[string][]string // a header's label: its orders, as presses go
	at      map[string]int      // a header's place in them; 0 — none
	presses int
}

func (p *headerPage) WaitFor(_ time.Duration, _ bool, locs ...Loc) (int, error) {
	for i, l := range locs {
		if _, ok := p.headers[l.Label]; ok {
			return i, nil
		}
	}
	return 0, errNone
}

var errNone = errors.New("no element")

func (p *headerPage) Value(l Loc) (string, error) {
	i := p.at[l.Label]
	if i == 0 {
		return "null", nil
	}
	return `"` + p.headers[l.Label][i-1] + `"`, nil
}

func (p *headerPage) Click(l Loc) error {
	p.presses++
	p.at[l.Label] = (p.at[l.Label] + 1) % (len(p.headers[l.Label]) + 1)
	return nil
}

// TestChooseOrder: the driver presses a column's header until it shows
// the step's order; an order no header shows is not enterable.
func TestChooseOrder(t *testing.T) {
	d := &Driver{r: &Runner{Timeout: time.Second}}
	page := func() *headerPage {
		return &headerPage{headers: map[string][]string{"sort:Office.Applications:Application.Board.score": {"score", "scoreDesc"}}, at: map[string]int{}}
	}
	up := page()
	if err := d.chooseOrder(up, "Office.Applications:Application.Board", "order", json.RawMessage(`"score"`)); err != nil || up.presses != 1 {
		t.Fatalf("score: %v, %d presses", err, up.presses)
	}
	down := page()
	if err := d.chooseOrder(down, "Office.Applications:Application.Board", "order", json.RawMessage(`"scoreDesc"`)); err != nil || down.presses != 2 {
		t.Fatalf("scoreDesc: %v, %d presses", err, down.presses)
	}
	err := d.chooseOrder(page(), "Office.Applications:Application.Board", "order", json.RawMessage(`"byStage"`))
	if err == nil || !strings.Contains(err.Error(), "no input order") {
		t.Fatalf("byStage: %v", err)
	}
}
