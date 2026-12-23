#!/usr/bin/env bash
# Prove di apk-cert-check.sh, con un apksigner finto.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
echo "abc123" >"$work/want"

# apksigner finto: stampa quello che c'è in $work/out ed esce con $work/rc.
cat >"$work/apksigner" <<FAKE
#!/usr/bin/env bash
cat "$work/out"
exit "\$(cat "$work/rc")"
FAKE
chmod +x "$work/apksigner"

case_() {
  local name="$1" out="$2" rc="$3" want_rc="$4" want_msg="$5" got got_rc=0
  printf '%s\n' "$out" >"$work/out"
  echo "$rc" >"$work/rc"
  got="$(APKSIGNER="$work/apksigner" "$here/apk-cert-check.sh" app.apk "$work/want" 2>&1)" || got_rc=$?
  if [[ "$got_rc" == "$want_rc" && "$got" == *"$want_msg"* ]]; then
    echo "✓ $name"
  else
    echo "✗ $name: $got_rc «$got»"
    fail=1
  fi
}

case_ "right key, new output" "V2 Signer: certificate SHA-256 digest: abc123" 0 0 "Firma giusta: abc123"
case_ "right key, old output" "Signer #1 certificate SHA-256 digest: abc123" 0 0 "Firma giusta"
case_ "another key" "V2 Signer: certificate SHA-256 digest: fff" 0 1 "firmato con un'altra chiave"
case_ "not signed" "DOES NOT VERIFY" 1 1 "non è firmato"
exit "$fail"
