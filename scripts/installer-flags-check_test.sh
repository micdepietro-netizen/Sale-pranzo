#!/usr/bin/env bash
# Tests for installer-flags-check.sh, with real builds of the installer.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
arch="$(cd "$here/../server" && go env GOHOSTARCH)"

# build <name> [more linker flags]
build() {
  (cd "$here/../server" && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" \
    go build -trimpath -ldflags "-s -w -X main.version=v3.1.0 ${2:-}" -o "$work/$1" ./cmd/sale-pranzo-installer)
}
# expect <pass|fail> <label> <binary>
expect() {
  local got=pass
  "$here/installer-flags-check.sh" "$work/$3" v3.1.0 "$arch" >/dev/null 2>&1 || got=fail
  if [[ "$got" == "$1" ]]; then echo "✓ $2"; else
    echo "✗ $2: $got"
    fail=1
  fi
}

build plain
build api "-X main.releaseAPI=http://127.0.0.1:8080/latest"
build cert "-X main.releaseCert=dHJpYWw="
expect pass "the plain build is accepted" plain
expect fail "a trial address is refused" api
expect fail "a trial certificate is refused" cert
exit "$fail"
