package shell

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"time"
)

// Artifact is a desktop build of a release for one system.
type Artifact struct {
	Path, URL, Platform, Arch string
}

// Release is the update manifest of a release channel (the Wails Update
// Manifest the shell's updater reads): each artifact with its SHA-256
// and the digest's Ed25519 signature by the release's key, which the
// shell holds the public half of — an artifact the key did not sign is
// never installed.
func Release(version, channel string, artifacts []Artifact, key ed25519.PrivateKey, now time.Time) ([]byte, error) {
	type art struct {
		URL           string `json:"url"`
		Filename      string `json:"filename"`
		Size          int64  `json:"size"`
		Platform      string `json:"platform"`
		Arch          string `json:"arch"`
		DigestAlgo    string `json:"digestAlgo"`
		Digest        string `json:"digest"`
		SignatureAlgo string `json:"signatureAlgo"`
		Signature     string `json:"signature"`
	}
	var arts []art
	for _, a := range artifacts {
		data, err := os.ReadFile(a.Path)
		if err != nil {
			return nil, err
		}
		sum := sha256.Sum256(data)
		arts = append(arts, art{URL: a.URL, Filename: filepath.Base(a.Path), Size: int64(len(data)), Platform: a.Platform, Arch: a.Arch,
			DigestAlgo: "sha256", Digest: base64.StdEncoding.EncodeToString(sum[:]),
			SignatureAlgo: "ed25519", Signature: base64.StdEncoding.EncodeToString(ed25519.Sign(key, sum[:]))})
	}
	return json.MarshalIndent(map[string]any{"schemaVersion": 1, "version": version, "channel": channel,
		"publishedAt": now.UTC().Format(time.RFC3339), "artifacts": arts}, "", "  ")
}
