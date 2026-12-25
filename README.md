# Sale-pranzo

Simulatore per l'occupazione delle tre sale da pranzo del ristorante: **Saletta**, **Rettangolare** e **Quadrata**, disegnate in scala con le misure rilevate in sala.

## Cosa fa

- Cinque sezioni, dalla barra in basso: Live, Pianta, Prenotazioni, Serata e Altro. L'app si apre sempre su Live, la sezione del cameriere: si segna chi è arrivato e chi è andato via, dalla pianta o dall'elenco, senza poter toccare la pianificazione. Sul telefono i pannelli salgono dal basso; sul tablet, in orizzontale, stanno a destra. Tema chiaro o scuro come il dispositivo.
- Pianta in scala delle tre sale, con zoom e quote in cm tra tavoli e muri.
- Tavoli da 80 × 80 cm componibili: in linea, a L o a U (ferro di cavallo), con o senza capotavola.
- Controllo degli spazi: passaggio tra le sedie, passaggio sul lato, spazio dietro le sedie contro il muro, corsia dagli ingressi. Le regole da festa hanno valori a parte.
- Elenco dei tavoli da disporre (prenotazioni), ordinabile, con disposizione automatica: gruppi divisi su più tavoli della stessa sala, Quadrata a file orizzontali, tavoli fissi e zone da lasciare libere.
- Simulazione della serata nel tempo con grafico di occupazione e barre per tavolo.
- Serate salvate sul dispositivo o, collegati al server, condivise: più persone modificano insieme la stessa serata e vedono subito le modifiche degli altri e il tavolo che ognuno ha selezionato.
- Stampa della disposizione (pianta ed elenco).
- Il server si aggiorna da solo alle release nuove.

## Struttura

- `web/`: l'app web.
  - `src/core/`: geometria, griglia da 5 cm, distanze, formati.
  - `src/plan/`: le sale misurate, il pavimento su griglia, le regole di spazio.
  - `src/tables/`: forme dei tavoli (in linea, L, U), sedie, nomi dei tavoli.
  - `src/checks/`: controlli della pianta (passaggi, muri, corsie, raggiungibilità).
  - `src/layout/`: disposizione automatica, capienza massima, file della Quadrata.
  - `src/sim/`: simulazione della serata.
  - `src/reservations/`, `src/state/`: prenotazioni, stato salvato, serate.
  - `src/sync/`: modifica condivisa con il server (documento della serata, modifiche, conferme e nuovi tentativi).
  - `src/ui/`: la pagina (Preact). `main.jsx` la avvia, `App.jsx` è la struttura con le sezioni, `context.js` tiene lo stato e l'annulla, `view.js` quello che è a schermo.
    - `sections/live/`, `sections/plan/`, `sections/bookings/`, `sections/evening/`, `sections/more/`: le cinque sezioni.
    - `plan/`: il disegno della pianta, i gesti, la vista, le scritte, le distanze e i passaggi.
    - `actions/`: quello che si fa a tavoli, prenotazioni, serate e disposizione, e la stampa.
    - `controls/`: i controlli comuni (pannelli, menu, interruttori, conferme, avvisi).
    - `live/`: il collegamento al server.
    - `styles/`: gli stili; i colori stanno solo in `tokens.css`.
  - `src/page.html`, `src/styles.css`: il modello della pagina e l'elenco degli stili.
  - `src/setup/`: la pagina di configurazione dell'app Android.
  - `build.mjs`: unisce tutto in `web/dist/index.html`, un file unico.
  - `test/`: test dei moduli di calcolo e, in `test/ui/`, dei file puri della pagina. `tests/e2e/`: test della pagina nel browser, divisi per sezione. `tests/golden/`: i casi reali con i risultati registrati.
- `server/`: server delle serate e installer per Debian.
- `android/`: app Android.
  - Al primo avvio chiede nome del dispositivo, nome della persona, IP Tailscale del server e codice di 6 cifre, e li verifica sul server.
  - Poi apre il simulatore dal server (sempre l'ultima versione); se il server non risponde usa la copia che ha dentro.
  - Tema chiaro o scuro come il dispositivo, verticale sui telefoni e orizzontale sui tablet; il tasto indietro torna di un passo nella pagina.
  - `web/src/setup/`: la pagina di configurazione. `Config.java`: i dati del collegamento, con i test JUnit.

## Comandi

Serve Node.js (ultima versione). Prima volta: `npm ci`.

- `npm run build`: costruisce `web/dist/index.html`.
- `npm run lint`: ESLint, Prettier e validazione HTML.
- `npm run test:unit`: test dei moduli di calcolo e dei file puri della pagina, con copertura minima del 95% delle righe (interfaccia esclusa).
- `npm run test:ui`: test della pagina nel browser (Playwright), compresa la prova di due dispositivi con il server vero (serve Go).
- `npm run coverage:ui`: come sopra, misurando la copertura dell'interfaccia (minimo 95%).
- Nella CI i test del browser sono divisi in 8 parti, secondo i secondi di ogni file in `web/tests/times.json`; per riscriverlo dai tempi di un run: `gh run view <id> --log >run.log && node web/tests/times.mjs run.log`.
- Nella CI i test dei moduli girano in 3 parti e un job unisce la copertura con monocart (`npm run coverage:unit:part`), che conta come coperta solo una riga eseguita per intero: la sua percentuale è più bassa di quella di `test:unit`.
- `npm run test:golden`: usa la pagina come farebbe una persona e confronta quello che mostra con i risultati registrati sui casi reali (127, 150 e 92 persone, festa, capienza, serata). Dura alcuni minuti.

Per usare un Chromium già installato: `CHROMIUM_PATH=/percorso/chromium`.

`scripts/update-e2e.sh` prova l'aggiornamento automatico su un Debian con systemd (servono Docker, Go e OpenSSL).

## Aggiornamento automatico del server

Il server nell'LXC si aggiorna da solo alle release di questo repository.
La prima versione con l'aggiornamento automatico si installa a mano, con l'installer della release.
I telefoni non si aggiornano da soli: l'APK nuovo si installa a mano.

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

- Sta in «Altro», nel gruppo «Aggiornamenti», quando il dispositivo è collegato.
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

## Creare l'APK

Servono Java 25, Gradle 9 e l'Android SDK (piattaforma 37.2, build-tools 37). Test e controlli: `gradle testDebugUnitTest lintRelease`.

1. Crea `android/local.properties` con `sdk.dir=/percorso/android-sdk`.
2. Per un APK firmato, metti la chiave in `android/` e crea `android/keystore.properties`:

   ```
   storeFile=nome-della-chiave.keystore
   storePassword=...
   keyAlias=...
   keyPassword=...
   ```

   La chiave e le password **non** sono nel repository. Usa sempre la stessa chiave, altrimenti l'aggiornamento non si installa sopra l'app esistente.

3. Aumenta `versionCode` e `versionName` in `android/app/build.gradle`.
4. Dalla cartella principale `npm run build`, poi da `android/`: `gradle assembleRelease`. La build copia `web/dist/index.html` negli asset.
5. L'APK è in `android/app/build/outputs/apk/release/app-release.apk`.

Con la pagina nuova va installato l'APK nuovo su ogni dispositivo.
Con quello vecchio la pagina funziona, ma le barre restano color vino e l'app resta sempre chiara.

## Release

Si lavora solo su rami separati da `main`.
Il push di un ramo non avvia la CI.
La CI parte con un tag `vX.Y.Z`, ad esempio `v3.0.1` (minore e correzione fino a 99).
La release viene pubblicata quando la pull request viene fusa in `main`.

### Flusso di tutti i giorni

1. Crea un ramo da `main` aggiornato:

   ```
   git switch main
   git pull
   git switch -c nome-ramo
   ```

2. Fai i commit e spingi il ramo:

   ```
   git push -u origin nome-ramo
   ```

3. Metti il tag sull'ultimo commit del ramo e spingi ramo e tag insieme:

   ```
   git tag v3.0.1
   git push origin nome-ramo v3.0.1
   ```

4. La CI apre la pull request verso `main`, con titolo `Release v3.0.1`.
   Se la pull request è già aperta, cambia solo il titolo.
5. La CI fa i controlli e intanto compila web, APK, server e installer.
   L'APK viene firmato con una chiave di prova usa e getta, solo per provare la firma.
   L'installer viene provato su un Debian pulito.
   L'aggiornamento automatico viene provato su un Debian con systemd, con un GitHub finto e una chiave usa e getta.
6. L'esito finale è il controllo `CI result`.
   Se servono altre modifiche, fai i commit e spingi il ramo: la CI riparte e la versione resta quella del tag.
   I run ancora in corso sui commit precedenti di quel ramo, anche quello partito dal tag, vengono annullati.
7. Quando è verde, fondi la pull request con un **merge commit** (non squash, non rebase).
8. La fusione avvia la release, che non ripete i controlli:
   - compila l'APK e lo firma con la chiave del ristorante;
   - controlla che la firma sia quella giusta (`android/release-cert.sha256`);
   - mette l'app web e l'APK dentro il server, per Intel/AMD e ARM;
   - crea gli installer, li prova su un Debian pulito e prova l'aggiornamento;
   - controlla che negli installer non ci siano indirizzi o certificati di prova;
   - scrive `SHA256SUMS`, con la versione nella prima riga, e lo firma con la chiave del ristorante;
   - controlla la firma e i file con lo stesso codice che usa il server;
   - pubblica su GitHub installer, APK, `SHA256SUMS` e `SHA256SUMS.sig`.

### Se la CI fallisce o `main` è andato avanti

Si spinge sopra lo stesso ramo: il tag resta dov'è e non ne serve un altro.

1. Se `main` è andato avanti, aggiorna il ramo:

   ```
   git fetch origin
   git merge origin/main
   ```

2. Se la CI è fallita, correggi e fai il commit.
3. Spingi:

   ```
   git push origin nome-ramo
   ```

La release contiene tutto il ramo, anche i commit arrivati dopo il tag.
Se la pull request viene fusa quando `main` è andato avanti dopo l'ultima CI, la release si ferma con un errore.
Se la release si ferma per un guasto temporaneo, rilancia il workflow `Release` dalla pagina Actions.
Se la fusione è già fatta e serve una correzione, si usa un ramo nuovo con una versione nuova.

### Pull request di Dependabot

Dependabot propone le versioni nuove delle azioni usate dai workflow.
La CI parte da sola sui suoi rami.
La pull request si guarda e si fonde a mano.
La sua fusione non pubblica nessuna release.

### Impostazioni su GitHub, una volta sola

Le può fare solo `micdepietro-netizen`.

Prima del primo tag:

1. Permetti ad Actions di creare pull request (Settings → Actions → General).

Prima della prima fusione:

2. Crea l'environment `release` e limitalo al ramo `main` (Settings → Environments).
3. Inserisci lì i due segreti, poi cancella quelli del repository (Settings → Secrets and variables → Actions).

Dopo la prima CI verde:

4. Proteggi `main`: solo pull request, solo merge commit, `CI result` obbligatorio, ramo aggiornato, niente push forzati, nessuna eccezione per l'amministratore.

Finché il punto 4 non è fatto, si può ancora scrivere direttamente su `main`.

### La chiave di firma

La chiave firma l'APK e le release che il server installa da solo.
I due segreti sono `ANDROID_KEYSTORE_BASE64` (il file della chiave in base64) e `ANDROID_KEYSTORE_PASSWORD`.
Stanno nell'environment `release`, non nei segreti del repository.
La chiave è PKCS12, quindi file e chiave hanno la stessa password.
Il nome della chiave (`simulatore`) non è un segreto.

Dalla 3.0.0 l'APK è firmato con una chiave nuova: sui dispositivi con una versione precedente l'app va disinstallata una volta.
Usa sempre questa chiave per le versioni successive: con un'altra l'aggiornamento non si installa.
Se la chiave cambia, anche il server va aggiornato a mano una volta.
GitHub non fa rileggere i segreti, quindi tieni una copia della chiave in un posto sicuro.
