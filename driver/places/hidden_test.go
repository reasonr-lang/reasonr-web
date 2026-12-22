package places

import (
	"testing"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
)

type body string

func (b body) Status() int           { return 200 }
func (b body) Body() ([]byte, error) { return []byte(b), nil }

// TestHiddenNode: a place the screen data hides, or one inside a card the
// caller may not read, is hidden without waiting on the page; a card still
// loading, with its record, without one or with a business error is not.
func TestHiddenNode(t *testing.T) {
	sc := &reasonr.UIScreen{Name: "Calendar", Nodes: []reasonr.UINode{
		{ID: 1, Children: []reasonr.UINode{{ID: 2, Children: []reasonr.UINode{{ID: 3}}}}},
		{ID: 4},
	}}
	for _, c := range []struct {
		data string
		node int
		want bool
	}{
		{`{"nodes":{"1":{"data":{"days":[1]}},"3":{"hidden":true}}}`, 3, true},
		{`{"nodes":{"1":{"errors":[{"name":"forbidden"}]}}}`, 3, true},
		{`{"nodes":{"1":{"data":null}}}`, 3, false},
		{`{"nodes":{"1":{"errors":[{"name":"notSynced"}]}}}`, 3, false},
		{`{"nodes":{"1":{"pending":true}}}`, 3, false},
		{`{"nodes":{"1":{"data":{"days":[1]}}}}`, 3, false},
		{`{"nodes":{"1":{"errors":[{"name":"forbidden"}]}}}`, 4, false},
		{`{"nodes":{}}`, 3, false},
	} {
		if got := hiddenNode(body(c.data), sc, c.node); got != c.want {
			t.Errorf("%s, node %d: hidden %v, want %v", c.data, c.node, got, c.want)
		}
	}
	if got := ancestors(sc.Nodes, 3); len(got) != 2 || got[0] != 1 || got[1] != 2 {
		t.Errorf("the ancestors of 3: %v", got)
	}
	if got := ancestors(sc.Nodes, 9); got != nil {
		t.Errorf("a node not on the screen: %v", got)
	}
}
