#!/usr/bin/env bash
# Tests for android-signing.sh, with a fake apksigner.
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

# Fake apksigner: records its arguments, the password it got and the state of
# the key file, writes a partial output, then exits with the code in $work/rc.
# If $work/signal exists, it sends that signal to the signing script.
cat >"$work/apksigner" <<FAKE
#!/usr/bin/env bash
printf '%s\n' "\$@" >"$work/args"
while ((\$#)); do
  case "\$1" in
    --ks) ks="\$2" ;;
    --ks-pass) v="\${2#env:}"; printf '%s' "\${!v}" >"$work/ks-pass" ;;
    --key-pass) v="\${2#env:}"; printf '%s' "\${!v}" >"$work/key-pass" ;;
    --out) out="\$2" ;;
  esac
  shift
done
stat -c %a "\$ks" >"$work/mode"
cat "\$ks" >"$work/key"
printf 'signed' >"\$out"
[[ ! -f "$work/signal" ]] || kill -s "\$(cat "$work/signal")" "\$PPID"
exit "\$(cat "$work/rc")"
FAKE
chmod +x "$work/apksigner"

key="$(printf 'trial-key' | base64)"
# A password with a space and a dollar must arrive intact.
password="p a\$s"
in="$work/in.apk"
apk="$work/out.apk"

reset() {
  rm -rf "$work/tmp" "$work/args" "$work/ks-pass" "$work/key-pass" "$work/mode" "$work/key" "$work/signal" "$apk"
  mkdir "$work/tmp"
  echo unsigned >"$in"
  echo "${1:-0}" >"$work/rc"
  rc=0
  out=""
}
# run [VAR=value ...]: the script in a clean environment, with its own TMPDIR.
run() {
  out="$(env -i PATH="$PATH" TMPDIR="$work/tmp" APKSIGNER="$work/apksigner" "$@" "$here/android-signing.sh" "$in" "$apk" 2>&1)" || rc=$?
}
sign() { run ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD="$password"; }
no_key_left() { [[ -z "$(ls -A "$work/tmp")" ]]; }
no_secret_printed() { [[ "$out" != *"$password"* && "$out" != *"$key"* && "$out" != *trial-key* ]]; }

reset
run ANDROID_KEYSTORE_PASSWORD=p
if ((rc != 0)) && [[ "$out" == *"Mancano i segreti per firmare l'APK: ANDROID_KEYSTORE_BASE64."* && ! -e "$apk" ]]; then
  pass "one missing secret is named"
else miss "one missing secret is named"; fi

reset
run
if ((rc != 0)) && [[ "$out" == *"ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD."* ]]; then
  pass "missing secrets stop the build"
else miss "missing secrets stop the build"; fi

reset
run ANDROID_KEYSTORE_BASE64='%%%' ANDROID_KEYSTORE_PASSWORD=p
if ((rc != 0)) && [[ "$out" == *"non è un testo base64 valido"* && ! -e "$apk" && ! -e "$work/args" ]] && no_key_left; then
  pass "bad base64 is refused"
else miss "bad base64 is refused"; fi

reset
sign
if ((rc == 0)) && [[ "$(cat "$apk")" == signed && "$(cat "$work/key")" == trial-key ]]; then
  pass "the APK is signed with the key from the secret"
else miss "the APK is signed with the key from the secret"; fi
if [[ "$(cat "$work/ks-pass")" == "$password" && "$(cat "$work/key-pass")" == "$password" ]]; then
  pass "the password arrives intact"
else miss "the password arrives intact"; fi
if ! grep -qF "$password" "$work/args" && grep -qx simulatore "$work/args"; then
  pass "the password is not in the arguments"
else miss "the password is not in the arguments"; fi
if [[ "$(cat "$work/mode")" == 600 ]]; then pass "the key file is private"; else miss "the key file is private"; fi
if no_key_left; then pass "the key is gone after success"; else miss "the key is gone after success"; fi
if no_secret_printed; then pass "nothing secret is printed on success"; else miss "nothing secret is printed on success"; fi

reset 7
echo stale >"$apk"
sign
if ((rc == 7)); then pass "the exit code of apksigner is kept"; else miss "the exit code of apksigner is kept"; fi
if [[ ! -e "$apk" ]]; then pass "no output APK after a failure"; else miss "no output APK after a failure"; fi
if no_key_left; then pass "the key is gone after a failure"; else miss "the key is gone after a failure"; fi
if no_secret_printed; then pass "nothing secret is printed on failure"; else miss "nothing secret is printed on failure"; fi

for signal in HUP INT TERM; do
  reset
  echo "$signal" >"$work/signal"
  sign
  if ((rc > 128)) && [[ ! -e "$apk" ]] && no_key_left; then
    pass "on $signal the key is gone and there is no output"
  else miss "on $signal the key is gone and there is no output"; fi
done

reset
apk="$in"
sign
if ((rc != 0)) && [[ "$(cat "$in")" == unsigned ]]; then
  pass "the input is never overwritten"
else miss "the input is never overwritten"; fi
apk="$work/out.apk"

reset
mkdir -p "$work/sdk/build-tools/36.0.0"
cp "$work/apksigner" "$work/sdk/build-tools/36.0.0/apksigner"
run ANDROID_KEYSTORE_BASE64="$key" ANDROID_KEYSTORE_PASSWORD="$password" APKSIGNER= ANDROID_HOME="$work/sdk"
if ((rc == 0)) && [[ -e "$apk" ]]; then
  pass "apksigner is found in the Android SDK"
else miss "apksigner is found in the Android SDK"; fi
exit "$fail"
