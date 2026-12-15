package places

import (
	"testing"

	reasonr "github.com/tycheg/reasonr-compiler"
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
