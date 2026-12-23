#!/usr/bin/env bash
# Prepara la firma dell'APK dai segreti di GitHub.
# Legge ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS e
# ANDROID_KEY_PASSWORD; scrive la chiave e keystore.properties nella cartella
# indicata (di solito android/), senza mai stamparli.
# Uso: android-signing.sh <cartella>
set -euo pipefail

dir="${1:?cartella del progetto Android}"
missing=()
for v in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
  [[ -n "${!v:-}" ]] || missing+=("$v")
done
if ((${#missing[@]})); then
  echo "Mancano i segreti per firmare l'APK: ${missing[*]}." >&2
  echo "Aggiungili in GitHub: Settings → Secrets and variables → Actions." >&2
  exit 1
fi
umask 077
if ! base64 -d <<<"$ANDROID_KEYSTORE_BASE64" >"$dir/release.keystore" 2>/dev/null || [[ ! -s "$dir/release.keystore" ]]; then
  echo "ANDROID_KEYSTORE_BASE64 non è un testo base64 valido." >&2
  exit 1
fi
{
  echo "storeFile=release.keystore"
  echo "storePassword=$ANDROID_KEYSTORE_PASSWORD"
  echo "keyAlias=$ANDROID_KEY_ALIAS"
  echo "keyPassword=$ANDROID_KEY_PASSWORD"
} >"$dir/keystore.properties"
echo "Chiave di firma pronta."
