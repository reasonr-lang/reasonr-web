package places

import "time"

// Session is a sign-in in the engine's test mode: what a page starts with.
type Session struct {
	Authorization string `json:"authorization"`
	Me            string `json:"me"`
	Label         string `json:"label"`
}

// Response is an answer of the engine's app API the page got.
type Response interface {
	Status() int
	Body() ([]byte, error)
}

// Loc finds elements by the label the runtime puts on them (data-rr on the
// web, the testID and the accessibility label on a phone): in the whole
// page, or inside the first element Within finds.
type Loc struct {
	Label  string
	Within *Loc
	// Last takes the last element of the label, not the first.
	Last bool
	// Holds finds a holder of the label instead (compiler plan 0067): a
	// control that shows it when pressed (rr.holds: data-rr-holds on the
	// web); Label is then empty.
	Holds string
	// Values narrows the label to the element whose passed values are
	// these, in JSON (rr.calls: data-rr-values on the web).
	Values string
	// Bare takes only an element that passes no values of its own: a
	// control the step's values are entered for.
	Bare bool
	// Visible takes only the elements shown.
	Visible bool
}

// HolderOf is a shown holder of a label in the whole page.
func HolderOf(label string) Loc { return Loc{Holds: label, Visible: true} }

// String is the location as a failure names it.
func (l Loc) String() string {
	s := l.Label
	if l.Holds != "" {
		s = "a holder of " + l.Holds
	}
	if l.Values != "" {
		s += " " + l.Values
	}
	if l.Within != nil {
		s = l.Within.String() + " › " + s
	}
	return s
}

// At is a label in the whole page.
func At(label string) Loc { return Loc{Label: label} }

// In is a label inside the first element of l.
func (l Loc) In(label string) Loc { return Loc{Label: label, Within: &l} }

// Page is one sign-in's view of the model's apps on a platform: a browser's
// page, a phone's app. The runtime's test hooks (the identifiers a create
// takes, the inputs' setters, the receipts) are the core's, on the web and
// on the phone alike; a page reaches them its own way.
type Page interface {
	// Goto shows an app's screen, /ui/<app>/<screen>?<params>, or the
	// app's menu, /ui/<app>.
	Goto(path string) error
	// Expect runs act and gives the first answer of the app API whose
	// method and address match.
	Expect(match func(method, url string) bool, act func() error) (Response, error)
	// WaitFor waits until one of the locations has an element (attached:
	// on the page, visible or not) and gives its index; timeout 0 is the
	// page's own.
	WaitFor(timeout time.Duration, attached bool, locs ...Loc) (int, error)
	// Count is the number of elements a location has now.
	Count(l Loc) int
	// Visible reports whether the location's element is visible now.
	Visible(l Loc) bool
	// Click presses the location's element.
	Click(l Loc) error
	// Type types text into the text input inside the location's element.
	Type(l Loc, text string) error
	// Value is the value a check reads from the location's element (the
	// result of a query); "" — the element shows none.
	Value(l Loc) (string, error)
	// Labels are the labels on the page that start with prefix, in order.
	Labels(prefix string) ([]string, error)
	// SetIDs queues the identifiers the place's new values take.
	SetIDs(ids []string) error
	// SetTarget is the identifier the next create sends.
	SetTarget(target any) error
	// SetZone is the zone of the user the test plays: the app sends it as
	// the user's, the queries' callerZone (compiler plan 0047).
	SetZone(zone string) error
	// HasInput reports whether an input of the label set its setter.
	HasInput(label string) (bool, error)
	// SetInput sets an input's value through its setter.
	SetInput(label string, v any) error
	// Receipts are what the runtime gave the user (kind:name); ok false —
	// a runtime older than receipts keeps none.
	Receipts() (got []string, ok bool, err error)
	// Thrown are the exceptions the app did not catch.
	Thrown() []string
	// Screenshot saves the page as a PNG file.
	Screenshot(file string) error
	// Close ends the page.
	Close()
}
