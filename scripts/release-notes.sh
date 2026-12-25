#!/usr/bin/env bash
# Istruzioni in testa alla pagina della release.
# Uso: release-notes.sh <versione> <proprietario/repository> <commit>
# The commit is the one the files are built from: the tag can be on an older one.
set -euo pipefail
version="${1:?versione}"
repo="${2:?repository}"
commit="${3:?commit}"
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
- Un server con l'aggiornamento automatico si aggiorna da solo ogni giorno alle 7:00 (ora di Roma).
- Il pulsante «Controlla aggiornamenti» del simulatore lo fa subito.
- Un server installato senza l'aggiornamento automatico va installato a mano una volta, con i comandi qui sopra.

## App Android

- Se sul dispositivo c'è una versione installata prima della 3.0.0 (la 2.2 o la 3.0 di prova): disinstallala una volta, poi installa questa. L'app ora è firmata con una chiave nuova e Android non accetta l'aggiornamento sopra quella vecchia. Le serate condivise restano sul server.
- Dal telefono apri \`http://<IP Tailscale del server>\` e scarica l'APK, oppure usa \`simulatore-sale-$version.apk\` qui sotto.
- Al primo avvio: nome del dispositivo, il tuo nome, IP Tailscale del server, codice di 6 cifre.

## Controllo dei file

- \`SHA256SUMS\`: impronte dei file, da controllare con \`sha256sum -c SHA256SUMS\`.
- \`SHA256SUMS.sig\`: firma di \`SHA256SUMS\` con la chiave del ristorante. Il server la controlla prima di aggiornarsi.
- File compilati dal commit [\`${commit::7}\`](https://github.com/$repo/commit/$commit).
NOTES
