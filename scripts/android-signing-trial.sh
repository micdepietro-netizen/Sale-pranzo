#!/usr/bin/env bash
# Trial signing with a throwaway key, to find out that signing is broken before
# a release needs it. It signs a copy of the APK with android-signing.sh, checks
# the certificate with apk-cert-check.sh and keeps nothing.
# It never uses the real key, even if the secrets are in the environment.
# Usage: android-signing-trial.sh <apk-in>   (needs keytool; APKSIGNER is optional)
set -euo pipefail

apk="${1:?APK to sign}"
here="$(cd "$(dirname "$0")" && pwd)"

umask 077
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

ANDROID_KEYSTORE_PASSWORD="$(head -c 24 /dev/urandom | base64)"
export ANDROID_KEYSTORE_PASSWORD
keytool -genkeypair -storetype PKCS12 -keystore "$tmp/trial.p12" -alias simulatore \
  -keyalg RSA -keysize 2048 -validity 1 -dname "CN=Signing trial" \
  -storepass:env ANDROID_KEYSTORE_PASSWORD
keytool -exportcert -keystore "$tmp/trial.p12" -alias simulatore \
  -storepass:env ANDROID_KEYSTORE_PASSWORD | sha256sum | cut -d' ' -f1 >"$tmp/cert.sha256"
ANDROID_KEYSTORE_BASE64="$(base64 -w0 "$tmp/trial.p12")"
export ANDROID_KEYSTORE_BASE64

"$here/android-signing.sh" "$apk" "$tmp/signed.apk"
"$here/apk-cert-check.sh" "$tmp/signed.apk" "$tmp/cert.sha256"
