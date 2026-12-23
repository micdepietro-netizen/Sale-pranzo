# Sale-pranzo

**La sala è già apparecchiata, prima ancora di aprire.**

Inserisci le prenotazioni e con un tocco i tavoli si dispongono sulla pianta in scala delle tre sale.\
Li sposti, li unisci e li ruoti: passaggi e distanze si controllano da soli.\
Fai scorrere la serata e vedi quando la sala si riempie.\
Tutti lavorano sulla stessa serata, in diretta, da telefono, tablet e computer.

![Le tre sale in pianta: i tavoli si uniscono, le sedie prendono posto e un tavolo passa da una sala all'altra](docs/immagini/sale.svg)

## Installazione

1. In un LXC Debian, come root:

   ```
   apt-get update && apt-get install -y curl
   curl -fLo installer https://github.com/micdepietro-netizen/Sale-pranzo/releases/latest/download/sale-pranzo-installer-linux-amd64
   chmod +x installer && ./installer
   ```

2. Scegli il codice di 6 cifre e fai il login a Tailscale.
3. Apri dal telefono l'indirizzo che compare e scarica l'app.

Il server poi si aggiorna da solo. Guide: [docs/](docs/README.md)
