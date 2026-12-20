package shell

import (
	"context"
	"crypto/ed25519"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/endpoint"
)

type host struct{}

func (host) Emit(string, ...any) bool                              { return true }
func (host) OnEvent(string, func(any)) func()                      { return func() {} }
func (host) OpenWindow(updater.WindowOptions) updater.WindowHandle { return nil }
func (host) Quit()                                                 {}

// TestSignedUpdate: the shell's updater installs a release the release
// key signed (compiler plan 0053, U5), and refuses an artifact that is not
// the one signed, or a release signed by another key.
func TestSignedUpdate(t *testing.T) {
	dir := t.TempDir()
	art := filepath.Join(dir, "reasonr-desktop")
	if err := os.WriteFile(art, []byte("#!/bin/sh\necho 1.1.0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	pub, priv, _ := ed25519.GenerateKey(nil)
	_, other, _ := ed25519.GenerateKey(nil)
	var manifest []byte
	served := []byte("#!/bin/sh\necho 1.1.0\n")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/stable.json") {
			_, _ = w.Write(manifest)
			return
		}
		_, _ = w.Write(served)
	}))
	defer srv.Close()
	try := func(key ed25519.PrivateKey) error {
		t.Helper()
		var err error
		manifest, err = Release("1.1.0", "stable", []Artifact{{Path: art, URL: srv.URL + "/dl/reasonr-desktop", Platform: "darwin", Arch: "arm64"}}, key, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		p, err := endpoint.New(endpoint.Config{URL: srv.URL + "/stable.json"})
		if err != nil {
			t.Fatal(err)
		}
		u := updater.New(host{})
		if err := u.Init(updater.Config{CurrentVersion: "1.0.0", Providers: []updater.Provider{p}, PublicKey: pub, Platform: "darwin", Arch: "arm64"}); err != nil {
			t.Fatal(err)
		}
		rel, err := u.Check(context.Background())
		if err != nil || rel == nil || rel.Version != "1.1.0" {
			t.Fatalf("check: %+v %v", rel, err)
		}
		return u.DownloadAndInstall(context.Background())
	}
	if err := try(priv); err != nil {
		t.Fatalf("a signed release: %v", err)
	}
	served = []byte("#!/bin/sh\necho evil\n")
	if err := try(priv); err == nil {
		t.Error("an artifact other than the one signed installs")
	}
	served = []byte("#!/bin/sh\necho 1.1.0\n")
	if err := try(other); err == nil {
		t.Error("a release signed by another key installs")
	}
}
