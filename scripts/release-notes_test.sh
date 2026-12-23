#!/usr/bin/env bash
# Prove di release-notes.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
notes="$("$here/release-notes.sh" v3.0.0 owner/repo)"
fail=0
for want in \
  "curl -fLO https://github.com/owner/repo/releases/download/v3.0.0/sale-pranzo-installer-linux-amd64" \
  "./sale-pranzo-installer-linux-amd64" \
  "simulatore-sale.apk" \
  "sha256sum -c SHA256SUMS" \
  "disinstallala una volta"; do
  if [[ "$notes" == *"$want"* ]]; then echo "✓ $want"; else
    echo "✗ manca: $want"
    fail=1
  fi
done
if "$here/release-notes.sh" v3.0.0 2>/dev/null; then
  echo "✗ without the repository it must fail"
  fail=1
else echo "✓ repository required"; fi
exit "$fail"
