#!/usr/bin/env bash
# Prove di release-version.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fail=0
expect() {
  local tag="$1" want="$2" got
  got="$("$here/release-version.sh" "$tag" 2>/dev/null | tr '\n' ' ')" || got="error"
  if [[ "$got" != "$want" ]]; then
    echo "✗ $tag: atteso «$want», ottenuto «$got»"
    fail=1
  else
    echo "✓ $tag"
  fi
}
expect v3.0.0 "name=3.0.0 code=30000 "
expect v3.0.1 "name=3.0.1 code=30001 "
expect v3.12.5 "name=3.12.5 code=31205 "
expect v3.08.09 "name=3.8.9 code=30809 "
expect v10.0.0 "name=10.0.0 code=100000 "
expect 3.0.0 "error"
expect v3.0 "error"
expect v3.0.100 "error"
expect v0.0.14 "error"
expect "" "error"
exit "$fail"
