#!/usr/bin/env bash
# Firma l'APK con la chiave presa dai segreti di GitHub.
#
# Due segreti: ANDROID_KEYSTORE_BASE64 (il file della chiave in base64) e
# ANDROID_KEYSTORE_PASSWORD. La chiave è PKCS12: file e chiave hanno la stessa
# password. Il nome della chiave (alias) non è un segreto.
# The key lives in a temporary folder, removed on every exit path. The password
# reaches apksigner through the environment, never as an argument.
# On failure no output APK is left.
# Usage: android-signing.sh <apk-in> <apk-out>   (APKSIGNER is optional)
set -euo pipefail

ALIAS=simulatore

apk_in="${1:?input APK}"
apk_out="${2:?output APK}"
missing=()
for v in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD; do
  [[ -n "${!v:-}" ]] || missing+=("$v")
done
if ((${#missing[@]})); then
  echo "Mancano i segreti per firmare l'APK: ${missing[*]}." >&2
  echo "Add them to the GitHub environment of this job: Settings → Environments." >&2
  exit 1
fi
if [[ "$apk_in" -ef "$apk_out" ]]; then
  echo "The input and the output APK are the same file: $apk_in" >&2
  exit 1
fi
rm -f -- "$apk_out"
signer="${APKSIGNER:-$(find "${ANDROID_HOME:?ANDROID_HOME}/build-tools" -name apksigner -type f | sort -V | tail -1)}"

umask 077
keydir="$(mktemp -d)"
cleanup() {
  local rc=$?
  rm -rf -- "$keydir"
  ((rc == 0)) || rm -f -- "$apk_out"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if ! base64 -d <<<"$ANDROID_KEYSTORE_BASE64" >"$keydir/release.keystore" 2>/dev/null || [[ ! -s "$keydir/release.keystore" ]]; then
  echo "ANDROID_KEYSTORE_BASE64 non è un testo base64 valido." >&2
  exit 1
fi
# Sign inside the temporary folder, so a partial APK is never seen outside.
"$signer" sign \
  --ks "$keydir/release.keystore" \
  --ks-key-alias "$ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD \
  --key-pass env:ANDROID_KEYSTORE_PASSWORD \
  --out "$keydir/signed.apk" \
  "$apk_in"
chmod 644 "$keydir/signed.apk"
mv -- "$keydir/signed.apk" "$apk_out"
echo "APK signed: $apk_out"
