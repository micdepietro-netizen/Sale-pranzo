#!/usr/bin/env bash
# Signs SHA256SUMS with the restaurant key, taken from the GitHub secrets, so
# the server in the LXC can check that a release is ours.
#
# The same two secrets as android-signing.sh: ANDROID_KEYSTORE_BASE64 (a PKCS12
# file in base64) and ANDROID_KEYSTORE_PASSWORD. The signature is RSA PKCS#1
# v1.5 with SHA-256, in binary form.
# The key lives in a temporary folder, removed on every exit path. The password
# reaches openssl through the environment, never as an argument.
# The signature is checked against the certificate built into the server, and on
# failure no output is left.
# Usage: sign-sums.sh <SHA256SUMS> <output .sig> [certificate]
set -euo pipefail

sums="${1:?SHA256SUMS file}"
out="${2:?output signature}"
cert="${3:-$(dirname "$0")/../server/internal/release/signing-cert.pem}"
missing=()
for v in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD; do
  [[ -n "${!v:-}" ]] || missing+=("$v")
done
if ((${#missing[@]})); then
  echo "Missing secrets to sign the checksums: ${missing[*]}." >&2
  echo "Add them to the GitHub environment of this job: Settings → Environments." >&2
  exit 1
fi
if [[ "$sums" -ef "$out" ]]; then
  echo "The checksums and the signature are the same file: $sums" >&2
  exit 1
fi
rm -f -- "$out"

umask 077
keydir="$(mktemp -d)"
cleanup() {
  local rc=$?
  rm -rf -- "$keydir"
  ((rc == 0)) || rm -f -- "$out"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if ! base64 -d <<<"$ANDROID_KEYSTORE_BASE64" >"$keydir/release.keystore" 2>/dev/null || [[ ! -s "$keydir/release.keystore" ]]; then
  echo "ANDROID_KEYSTORE_BASE64 is not valid base64." >&2
  exit 1
fi
# extract [-legacy]: older tools encrypt the file in ways OpenSSL 3 has off.
extract() {
  openssl pkcs12 "$@" -in "$keydir/release.keystore" -passin env:ANDROID_KEYSTORE_PASSWORD \
    -nocerts -noenc -out "$keydir/key.pem" 2>/dev/null
}
if ! extract && ! extract -legacy; then
  echo "The key file cannot be opened: wrong password, or not a PKCS12 file." >&2
  exit 1
fi
# Sign inside the temporary folder, so an unchecked signature is never outside.
openssl dgst -sha256 -sign "$keydir/key.pem" -out "$keydir/sums.sig" "$sums"
openssl x509 -in "$cert" -pubkey -noout >"$keydir/public.pem"
if ! openssl dgst -sha256 -verify "$keydir/public.pem" -signature "$keydir/sums.sig" "$sums" >/dev/null 2>&1; then
  echo "The key of the secrets does not match the certificate $cert." >&2
  exit 1
fi
chmod 644 "$keydir/sums.sig"
mv -- "$keydir/sums.sig" "$out"
echo "Checksums signed: $out"
