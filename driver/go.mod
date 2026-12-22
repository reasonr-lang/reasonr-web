module github.com/reasonr-lang/reasonr-web/driver

go 1.27.4

require (
	github.com/mxschmitt/playwright-go v0.6401.0
	github.com/reasonr-lang/reasonr-compiler v0.7.11
	github.com/reasonr-lang/reasonr-engine v0.7.11
	github.com/reasonr-lang/reasonr-engine/port v0.7.11
	github.com/reasonr-lang/reasonr-web/desktop v0.7.11
)

require (
	github.com/deckarep/golang-set/v2 v2.9.0 // indirect
	github.com/go-stack/stack v1.8.1 // indirect
	go.mongodb.org/mongo-driver v1.17.10 // indirect
)

// The desktop shell of the same repository: its tag desktop/vX.Y.Z comes
// with the release (reasonr-release pins the require above).
replace github.com/reasonr-lang/reasonr-web/desktop => ../desktop
