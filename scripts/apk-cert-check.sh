#!/usr/bin/env bash
# Controlla che l'APK sia firmato con la chiave del ristorante: con un'altra
# chiave non si installerebbe sopra l'app già presente sui dispositivi.
# Uso: apk-cert-check.sh <apk> <file con l'impronta SHA-256 attesa>
set -euo pipefail

apk="${1:?APK}"
want="$(tr -d '[:space:]' <"${2:?impronta attesa}")"
signer="${APKSIGNER:-$(find "${ANDROID_HOME:?ANDROID_HOME}/build-tools" -name apksigner -type f | sort -V | tail -1)}"
got="$("$signer" verify --print-certs "$apk" 2>/dev/null | sed -nE 's/^(Signer #1|V[0-9.]+ Signer):? certificate SHA-256 digest: //p' | head -1 || true)"
if [[ -z "$got" ]]; then
  echo "L'APK non è firmato." >&2
  exit 1
fi
if [[ "$got" != "$want" ]]; then
  echo "L'APK è firmato con un'altra chiave ($got invece di $want)." >&2
  echo "Controlla il segreto ANDROID_KEYSTORE_BASE64." >&2
  exit 1
fi
echo "Firma giusta: $got"
