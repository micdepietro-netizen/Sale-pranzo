#!/usr/bin/env bash
# Tests for sign-sums.sh, with a throwaway key made here. The signature is also
# checked with the code the server in the LXC uses.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
pass() { echo "✓ $1"; }
miss() {
  echo "✗ $1: ${rc:-} «${out:-}»"
  fail=1
}

# A password with a space and a dollar must arrive intact.
password="p a\$s"
# keystore <name>: a PKCS12 key with its certificate, like the Android one.
keystore() {
  openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=trial -days 2 \
    -keyout "$work/$1.pem" -out "$work/$1-cert.pem" 2>/dev/null
  PASS="$password" openssl pkcs12 -export -name simulatore -passout env:PASS \
    -inkey "$work/$1.pem" -in "$work/$1-cert.pem" -out "$work/$1.p12"
}
keystore trial
keystore other
key="$(base64 -w0 "$work/trial.p12")"
keyline="$(sed -n 2p "$work/trial.pem")"

files="$work/files"
mkdir "$files"
echo amd >"$files/sale-pranzo-installer-linux-amd64"
echo arm >"$files/sale-pranzo-installer-linux-arm64"
sums="$files/SHA256SUMS"
sig="$sums.sig"

reset() {
  rm -rf "$work/tmp" "$sig"
  mkdir "$work/tmp"
  {
    echo "# sale-pranzo v3.1.0"
    (cd "$files" && sha256sum sale-pranzo-installer-linux-amd64 sale-pranzo-installer-linux-arm64)
  } >"$sums"
  rc=0
  out=""
}
# run [VAR=value ...]: the script in a clean environment, with its own TMPDIR.
run() {
  out="$(env -i PATH="$PATH" TMPDIR="$work/tmp" "$@" "$here/sign-sums.sh" "$sums" "$sig" "${cert:-$work/trial-cert.pem}" 2>&1)" || rc=$?
}
sign() { run ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD="$password"; }
no_key_left() { [[ -z "$(ls -A "$work/tmp")" ]]; }
no_secret_printed() { [[ "$out" != *"$password"* && "$out" != *"${key:0:40}"* && "$out" != *"$keyline"* ]]; }

reset
run ANDROID_KEYSTORE_PASSWORD=p
if ((rc != 0)) && [[ "$out" == *"Missing secrets to sign the checksums: ANDROID_KEYSTORE_BASE64."* && ! -e "$sig" ]]; then
  pass "one missing secret is named"
else miss "one missing secret is named"; fi

reset
run
if ((rc != 0)) && [[ "$out" == *"ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD."* ]]; then
  pass "missing secrets stop the build"
else miss "missing secrets stop the build"; fi

reset
echo stale >"$sig"
run ANDROID_KEYSTORE_BASE64='%%%' ANDROID_KEYSTORE_PASSWORD=p
if ((rc != 0)) && [[ "$out" == *"not valid base64"* && ! -e "$sig" ]] && no_key_left; then
  pass "bad base64 is refused, with no old signature left"
else miss "bad base64 is refused, with no old signature left"; fi

reset
sign
if ((rc == 0)) && openssl dgst -sha256 -verify <(openssl x509 -in "$work/trial-cert.pem" -pubkey -noout) -signature "$sig" "$sums" >/dev/null 2>&1; then
  pass "the checksums are signed with the key from the secret"
else miss "the checksums are signed with the key from the secret"; fi
if no_key_left; then pass "the key is gone after success"; else miss "the key is gone after success"; fi
if no_secret_printed; then pass "nothing secret is printed on success"; else miss "nothing secret is printed on success"; fi
if (cd "$here/../server" && go run ./cmd/sale-pranzo-check-release -cert "$work/trial-cert.pem" v3.1.0 "$files") 2>"$work/check"; then
  pass "the code of the server accepts the signature"
else
  out="$(cat "$work/check")"
  miss "the code of the server accepts the signature"
fi
if (cd "$files" && sha256sum -c SHA256SUMS >/dev/null 2>&1); then
  pass "sha256sum -c accepts the file with the version line"
else miss "sha256sum -c accepts the file with the version line"; fi

reset
run ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD=wrong-password
if ((rc != 0)) && [[ ! -e "$sig" && "$out" != *wrong-password* ]] && no_key_left && no_secret_printed; then
  pass "a wrong password leaves nothing"
else miss "a wrong password leaves nothing"; fi

reset
cert="$work/other-cert.pem"
sign
if ((rc != 0)) && [[ "$out" == *"does not match the certificate"* && ! -e "$sig" ]] && no_key_left && no_secret_printed; then
  pass "a key that is not the one of the certificate is refused"
else miss "a key that is not the one of the certificate is refused"; fi
cert=""

# Without a certificate argument the one built into the server is used.
reset
out="$(env -i PATH="$PATH" TMPDIR="$work/tmp" ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD="$password" "$here/sign-sums.sh" "$sums" "$sig" 2>&1)" || rc=$?
if ((rc != 0)) && [[ "$out" == *"does not match the certificate"* && ! -e "$sig" ]]; then
  pass "the certificate of the server is the default"
else miss "the certificate of the server is the default"; fi

# A fake openssl that signs and then sends a signal to the script.
mkdir "$work/bin"
cat >"$work/bin/openssl" <<FAKE
#!/usr/bin/env bash
"$(command -v openssl)" "\$@" || exit
if [[ "\$*" == *-sign* ]]; then kill -s "\$SIGNAL" "\$PPID"; fi
FAKE
chmod +x "$work/bin/openssl"
for signal in HUP INT TERM; do
  reset
  run PATH="$work/bin:$PATH" SIGNAL="$signal" ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD="$password"
  if ((rc > 128)) && [[ ! -e "$sig" ]] && no_key_left; then
    pass "on $signal the key is gone and there is no output"
  else miss "on $signal the key is gone and there is no output"; fi
done

reset
before="$(cat "$sums")"
out="$(env -i PATH="$PATH" TMPDIR="$work/tmp" ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD="$password" "$here/sign-sums.sh" "$sums" "$sums" 2>&1)" || rc=$?
if ((rc != 0)) && [[ "$(cat "$sums")" == "$before" ]]; then
  pass "the input is never overwritten"
else miss "the input is never overwritten"; fi

# A keystore made by an old tool: RC2 and 3DES, off by default in OpenSSL 3.
reset
PASS="$password" openssl pkcs12 -export -legacy -name simulatore -passout env:PASS \
  -inkey "$work/trial.pem" -in "$work/trial-cert.pem" -out "$work/legacy.p12"
run ANDROID_KEYSTORE_BASE64="$(base64 -w0 "$work/legacy.p12")" ANDROID_KEYSTORE_PASSWORD="$password"
if ((rc == 0)) && [[ -s "$sig" ]] && no_key_left; then
  pass "a keystore with old encryption works"
else miss "a keystore with old encryption works"; fi

reset
run ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD=wrong
if ((rc != 0)) && [[ "$out" == *"cannot be opened"* && ! -e "$sig" ]] && no_key_left; then
  pass "a wrong password is named"
else miss "a wrong password is named"; fi
exit "$fail"
