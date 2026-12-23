#!/usr/bin/env bash
# Istruzioni in testa alla pagina della release.
# Uso: release-notes.sh <versione> <proprietario/repository>
set -euo pipefail
version="${1:?versione}"
repo="${2:?repository}"
base="https://github.com/$repo/releases/download/$version"
cat <<NOTES
## Installazione sul server (LXC Debian)

- Scarica l'installer (PC e server Intel/AMD; per ARM usa \`sale-pranzo-installer-linux-arm64\`):
  \`\`\`
  curl -fLO $base/sale-pranzo-installer-linux-amd64
  \`\`\`
- Avvialo come root e segui le istruzioni:
  \`\`\`
  chmod +x sale-pranzo-installer-linux-amd64
  ./sale-pranzo-installer-linux-amd64
  \`\`\`
- Per aggiornare un server già installato: stessi comandi, tiene codice e serate.

## App Android

- Dal telefono apri \`http://<IP Tailscale del server>\` e scarica l'APK, oppure usa \`simulatore-sale.apk\` qui sotto.
- Al primo avvio: nome del dispositivo, il tuo nome, IP Tailscale del server, codice di 6 cifre.

## Controllo dei file

- \`SHA256SUMS\`: impronte dei file, da controllare con \`sha256sum -c SHA256SUMS\`.
NOTES
