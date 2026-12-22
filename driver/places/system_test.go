package places

import (
	"encoding/json"
	"testing"

	reasonr "github.com/reasonr-lang/reasonr-compiler"
)

// TestSystem: a role of an external system and a role no app admits act
// through the API; a role an app admits and an actor act through places.
func TestSystem(t *testing.T) {
	r := &Runner{Schema: &reasonr.Schema{}, UI: &reasonr.UI{Apps: []reasonr.UIApp{{Name: "Desk", Roles: []string{"admin"}}}}}
	r.Start()
	r.systems["mailer"] = true
	d := &Driver{r: r}
	for _, c := range []struct {
		roles []string
		want  bool
	}{
		{[]string{"mailer"}, true},
		{[]string{"sync"}, true},
		{[]string{"admin"}, false},
		{[]string{"admin", "sync"}, false},
		{nil, false},
	} {
		if got := d.system(reasonr.Caller{Roles: c.roles}); got != c.want {
			t.Errorf("%v: system %v, want %v", c.roles, got, c.want)
		}
	}
}

// TestCalledByPrimitive: a command bound only to a primitive's command
// parameter — beside the menu or on a screen — is the primitive's.
func TestCalledByPrimitive(t *testing.T) {
	ping := reasonr.UIPrimValue{Name: "ping", Command: &reasonr.UIBind{Type: "Activity.Staff", Method: "Beat", Command: true}}
	move := reasonr.UIPrimValue{Name: "move", Command: &reasonr.UIBind{Type: "Crm.Deal", Method: "Move", Command: true}}
	r := &Runner{UI: &reasonr.UI{
		Apps:    []reasonr.UIApp{{Name: "Desk", Nodes: []reasonr.UINode{{ID: 1, Params: []reasonr.UIPrimValue{ping}}}}},
		Screens: []reasonr.UIScreen{{Name: "Board", Nodes: []reasonr.UINode{{ID: 1, Children: []reasonr.UINode{{ID: 2, Params: []reasonr.UIPrimValue{move}}}}}}},
	}}
	for _, c := range []struct {
		typ, method string
		want        bool
	}{{"Activity.Staff", "Beat", true}, {"Crm.Deal", "Move", true}, {"Crm.Deal", "Lose", false}} {
		if got := r.calledByPrimitive(c.typ, c.method); got != c.want {
			t.Errorf("%s.%s: %v, want %v", c.typ, c.method, got, c.want)
		}
	}
}

// TestKeyField: a screen parameter comes from a field of a composite target.
func TestKeyField(t *testing.T) {
	key := json.RawMessage(`{"campaign":"c1","person":"p1"}`)
	if v := keyField(key, "campaign"); string(v) != `"c1"` {
		t.Fatalf("campaign: %s", v)
	}
	if v := keyField(key, "topic"); v != nil {
		t.Fatalf("topic: %s", v)
	}
	if v := keyField(json.RawMessage(`"plain"`), "campaign"); v != nil {
		t.Fatalf("a plain key: %s", v)
	}
}
