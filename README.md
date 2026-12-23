# Sale-pranzo

Simulatore per l'occupazione delle tre sale da pranzo del ristorante: **Saletta**, **Rettangolare** e **Quadrata**, disegnate in scala con le misure rilevate in sala.

## Cosa fa

- Pianta in scala delle tre sale, con zoom e quote in cm tra tavoli e muri.
- Tavoli da 80 × 80 cm componibili: in linea, a L o a U (ferro di cavallo), con o senza capotavola.
- Controllo degli spazi: passaggio tra le sedie, passaggio sul lato, spazio dietro le sedie contro il muro, corsia dagli ingressi. Le regole da festa hanno valori a parte.
- Elenco dei tavoli da disporre (prenotazioni), ordinabile, con disposizione automatica: gruppi divisi su più tavoli della stessa sala, Quadrata a file orizzontali, tavoli fissi e zone da lasciare libere.
- Simulazione della serata nel tempo con grafico di occupazione e barre per tavolo.
- Serate salvate sul dispositivo o, collegati al server, condivise: più persone modificano insieme la stessa serata e vedono subito le modifiche degli altri e il tavolo che ognuno ha selezionato.
- Stampa della disposizione (pianta ed elenco).

## Installazione

Sul server: un LXC Debian su Proxmox, da root.

```
apt-get update && apt-get install -y curl && curl -fLo sale-pranzo-installer https://github.com/micdepietro-netizen/Sale-pranzo/releases/latest/download/sale-pranzo-installer-linux-amd64 && chmod +x sale-pranzo-installer && ./sale-pranzo-installer
```

Su un server ARM sostituisci `linux-amd64` con `linux-arm64`.

L'installazione è guidata: chiede il codice di accesso, collega Tailscale e alla fine spiega come installare l'app sui telefoni.

## Documentazione

Sviluppo, release e firma dell'app: [docs/](docs/README.md).
