#!/usr/bin/env bash
# Proves that a published installer has no trial API address and no trial
# certificate built in: it must be, byte for byte, what a build with the version
# as its only variable gives. Go builds are reproducible from the same tree and
# toolchain, so run it where the installer was built, with the server still in
# place.
# Usage: installer-flags-check.sh <installer> <version> <arch>
set -euo pipefail

installer="$(realpath "${1:?installer}")"
version="${2:?version}"
arch="${3:?architecture}"
server="$(cd "$(dirname "$0")/../server" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

(cd "$server" && env -u GOFLAGS CGO_ENABLED=0 GOOS=linux GOARCH="$arch" \
  go build -trimpath -ldflags "-s -w -X main.version=$version" -o "$work/expected" ./cmd/sale-pranzo-installer)
if ! cmp -s "$work/expected" "$installer"; then
  echo "::error::$installer is not the plain build of version $version: main.releaseAPI, main.releaseCert or something else was set."
  exit 1
fi
echo "No trial address or certificate in $installer."
