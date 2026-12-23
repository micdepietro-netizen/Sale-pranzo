#!/usr/bin/env bash
# Prove di android-signing.sh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
pass() { echo "✓ $1"; }
miss() {
  echo "✗ $1"
  fail=1
}
run() { env -i PATH="$PATH" "$@" "$here/android-signing.sh" "$work" 2>&1; }

rc=0
out="$(run)" || rc=$?
if ((rc != 0)) && [[ "$out" == *"ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD"* ]]; then
  pass "missing secrets stop the build"
else miss "missing secrets stop the build"; fi

rc=0
out="$(run ANDROID_KEYSTORE_BASE64='%%%' ANDROID_KEYSTORE_PASSWORD=p ANDROID_KEY_ALIAS=a ANDROID_KEY_PASSWORD=k)" || rc=$?
if ((rc != 0)) && [[ "$out" == *"non è un testo base64 valido"* ]]; then
  pass "bad base64 is refused"
else miss "bad base64 is refused"; fi

key="$(printf 'chiave-di-prova' | base64)"
# Una password con spazio e dollaro deve arrivare intatta.
password="p a\$s"
out="$(run ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD="$password" ANDROID_KEY_ALIAS=simulatore ANDROID_KEY_PASSWORD=k)"
props="$work/keystore.properties"
if [[ "$(cat "$work/release.keystore")" == chiave-di-prova ]]; then pass "the key file is written"; else miss "the key file is written"; fi
if grep -qx "storeFile=release.keystore" "$props" && grep -qxF "storePassword=$password" "$props" && grep -qx "keyAlias=simulatore" "$props"; then
  pass "the properties point to it"
else miss "the properties point to it"; fi
if [[ "$(stat -c %a "$props")" == 600 && "$(stat -c %a "$work/release.keystore")" == 600 ]]; then
  pass "files are private"
else miss "files are private"; fi
if [[ "$out" == "Chiave di firma pronta." ]]; then pass "nothing secret is printed"; else miss "nothing secret is printed"; fi
exit "$fail"
