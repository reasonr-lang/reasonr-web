GO ?= go
# The npm workspace (packages/runtime, std-ui, vite and app, the built-in
# bundle's build) and three Go modules: bundle (the build, embedded; tags
# bundle/vX.Y.Z), desktop (the desktop app's shell on Wails v3, compiler
# plan 0053, U5; tags desktop/vX.Y.Z) and driver (the web test driver and
# --driver desktop; tags driver/vX.Y.Z). The driver's browser tests run in
# reasonr-dist: they need a whole reasonrd. The desktop app's window needs
# the system's webview to build (cgo): CI checks its shell, which is Go
# alone, and the window builds on each system (bundle-mac.sh).
GOMODS = bundle driver
GOPURE = desktop/shell

.PHONY: all check web web-check fmt-check vet lint test install publish api-diff

all: check

check: web-check fmt-check vet lint test

# The type check, the packages' API reports (etc/*.api.md, compiler plan
# 0056: npm run api -- --local writes them), the conformance suite, the
# built-in bundle in bundle/src/dist (reasonrd embeds it).
web:
	npm ci && npm run typecheck && npm run api && npm test && npm run build

# The committed build matches the sources (CI).
web-check: web
	git diff --exit-code -- bundle/src/dist

fmt-check:
	@out=$$(gofmt -l $(GOMODS) desktop); if [ -n "$$out" ]; then echo "gofmt needed:"; echo "$$out"; exit 1; fi

vet:
	for d in $(GOMODS) $(GOPURE); do (cd $$d && $(GO) vet ./...) || exit 1; done

lint:
	for d in $(GOMODS) $(GOPURE); do (cd $$d && staticcheck ./...) || exit 1; done

test:
	for d in $(GOMODS) $(GOPURE); do (cd $$d && $(GO) test ./...) || exit 1; done

# reasonr-ui into the global npm bin: it finds a UI build and runs it.
install:
	npm install -g --no-audit --no-fund ./packages/vite

# The npm packages to npmjs.com (an account that owns the @reasonr scope).
publish:
	npm publish -w packages/runtime -w packages/std-ui -w packages/vite

# The Go API changes since the last release (compiler plan 0056, F3): an
# incompatible one fails unless a commit says why (Breaks-API: <why>).
api-diff:
	ci/api-diff.sh bundle desktop driver

# The stages of continuous delivery (reasonr-release): commit — the fast
# checks, no service, run before every commit by .githooks/pre-commit
# (git config core.hooksPath .githooks) and first in a release, every
# repository at once; acceptance — the slower checks, against the
# services (REASONR_TEST_*), after it.
.PHONY: commit acceptance npm-check
commit: check npm-check
acceptance:

# The release's npm.yml publishing, run dry on the packages npm pack makes
# of these directories: the command a release runs on its tarballs is the
# one checked here (0.8.1's took a tarball's path for a GitHub repository).
NPM_PACKAGES = packages/core packages/runtime packages/std-ui packages/vite
npm-check:
	@d=npm-check.tarballs; rm -rf $$d; mkdir $$d; trap 'rm -rf npm-check.tarballs' EXIT; \
	for p in $(NPM_PACKAGES); do (cd $$p && npm pack --silent --pack-destination "$(CURDIR)/$$d" > /dev/null) || exit 1; done; \
	.github/npm-publish.sh --dry-run $$d
