# Server

## Installazione

Serve un container LXC con Debian. I comandi sono nel [README](../README.md#installazione).

- Su ARM sostituisci `linux-amd64` con `linux-arm64`.
- L'installer chiede il codice di 6 cifre, installa Tailscale e mostra il link per il login.
- Alla fine mostra l'indirizzo da aprire dai dispositivi.
- Il server parte da solo a ogni riavvio dell'LXC.

Per Tailscale è meglio abilitare `/dev/net/tun`. Sul Proxmox, nel file `/etc/pve/lxc/<ID>.conf`, aggiungi e poi riavvia il container:

```
lxc.cgroup2.devices.allow: c 10:200 rwm
lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file
```

Senza, Tailscale funziona lo stesso in modalità userspace.

## Dove sono le cose

- Serate: `/var/lib/sale-pranzo/serate.json`.
- Codice di accesso: `/etc/sale-pranzo/env`. Per cambiarlo, rilancia l'installer.
- Registro: `journalctl -u sale-pranzo`.

## Aggiornamento automatico

Il server si aggiorna da solo alle release di questo repository, dalla versione 3.0.1.
Con una versione più vecchia, lancia una volta l'installer a mano.

### Quando

- Il controllo parte ogni giorno alle 7:00, ora di Roma.
- Se alle 7:00 l'LXC è spento, il controllo si fa il giorno dopo.
- Durante l'aggiornamento il server resta fermo per qualche secondo.

### Cosa viene controllato

- Conta solo l'ultima release, escluse bozze e versioni di prova.
- La versione deve essere più alta di quella installata.
- `SHA256SUMS` deve avere la firma del ristorante, la stessa chiave dell'APK.
- La versione scritta in `SHA256SUMS` deve essere quella della release.
- L'impronta dell'installer deve essere quella scritta in `SHA256SUMS`.

Codice di accesso, serate e Tailscale restano come sono.

### Se la versione nuova non parte

- Il server ha un minuto per rispondere con la versione nuova.
- Se non risponde, tornano il programma, i servizi e le serate di prima.
- Il controllo delle 7:00 non riprova quella versione.
- Il pulsante la riprova.

### Il pulsante nel simulatore

- Sta nel riquadro «Modifica insieme», quando il dispositivo è collegato.
- «Controlla aggiornamenti» cerca subito una release nuova.
- Se c'è, compare «Aggiorna adesso».
- Senza conferma, l'aggiornamento si fa alle 7:00.
- Ad aggiornamento fatto, «Ricarica» carica la pagina nuova.

### A mano

Nell'LXC, come root:

```
sale-pranzo-update
```

Il comando non riprova una versione che non è partita.

### Dove leggere l'esito

Registro dei controlli delle 7:00 e di quelli chiesti dal pulsante:

```
journalctl -u sale-pranzo-update -u sale-pranzo-update-request
```

Ultimo stato:

```
cat /run/sale-pranzo-update/stato.json
```

Lo stato si cancella quando l'LXC si riavvia.
Il comando a mano scrive il suo registro solo nel terminale.

### Come spegnerlo

Solo il controllo delle 7:00 (il pulsante continua a funzionare):

```
systemctl disable --now sale-pranzo-update.timer
```

Anche le richieste del pulsante:

```
systemctl disable --now sale-pranzo-update.timer sale-pranzo-update.path
```

Per riaccendere:

```
systemctl enable --now sale-pranzo-update.timer sale-pranzo-update.path
```

Un aggiornamento non riaccende quello che è spento.
L'installer lanciato a mano, senza comandi, riaccende tutto.
