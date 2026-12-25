#!/usr/bin/env bash
# Prove di release-notes.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
notes="$("$here/release-notes.sh" v3.0.0 owner/repo 0123456789abcdef0123456789abcdef01234567)"
fail=0
for want in \
  "curl -fLO https://github.com/owner/repo/releases/download/v3.0.0/sale-pranzo-installer-linux-amd64" \
  "./sale-pranzo-installer-linux-amd64" \
  "simulatore-sale-v3.0.0.apk" \
  "sha256sum -c SHA256SUMS" \
  "si aggiorna da solo ogni giorno alle 7:00 (ora di Roma)" \
  "installato a mano una volta" \
  "SHA256SUMS.sig" \
  "disinstallala una volta" \
  "[\`0123456\`](https://github.com/owner/repo/commit/0123456789abcdef0123456789abcdef01234567)"; do
  if [[ "$notes" == *"$want"* ]]; then echo "✓ $want"; else
    echo "✗ manca: $want"
    fail=1
  fi
done
if "$here/release-notes.sh" v3.0.0 2>/dev/null; then
  echo "✗ without the repository it must fail"
  fail=1
else echo "✓ repository required"; fi
if "$here/release-notes.sh" v3.0.0 owner/repo 2>/dev/null; then
  echo "✗ without the commit it must fail"
  fail=1
else echo "✓ commit required"; fi
exit "$fail"
