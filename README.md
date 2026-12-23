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
  - `src/ui/`: la pagina (disegno, pannelli, interazione), più `page.html` e `styles.css`.
  - `build.mjs`: unisce tutto in `web/dist/index.html`, un file unico.
  - `test/`: test dei moduli di calcolo. `tests/e2e/`: test della pagina nel browser. `tests/golden/`: i casi reali con i risultati registrati.
- `server/`: server delle serate e installer per Debian.
- `android/`: app Android.
  - Al primo avvio chiede nome del dispositivo, nome della persona, IP Tailscale del server e codice di 6 cifre, e li verifica sul server.
  - Poi apre il simulatore dal server (sempre l'ultima versione); se il server non risponde usa la copia che ha dentro.
  - `web/src/setup/`: la pagina di configurazione. `Config.java`: i dati del collegamento, con i test JUnit.

## Comandi

Serve Node.js (ultima versione). Prima volta: `npm ci`.

- `npm run build`: costruisce `web/dist/index.html`.
- `npm run lint`: ESLint, Prettier e validazione HTML.
- `npm run test:unit`: test dei moduli di calcolo, con copertura minima del 95% delle righe.
- `npm run test:ui`: test della pagina nel browser (Playwright), compresa la prova di due dispositivi con il server vero (serve Go).
- `npm run coverage:ui`: come sopra, misurando la copertura dell'interfaccia (minimo 95%).
- `npm run test:golden`: confronta la disposizione automatica con i risultati registrati sui casi reali (127, 150 e 92 persone, festa, capienza, serata). Dura alcuni minuti.

Per usare un Chromium già installato: `CHROMIUM_PATH=/percorso/chromium`.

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

## Release

Una release parte da un tag `vX.Y.Z` (ad esempio `v3.0.0`): la CI fa gli stessi controlli di sempre, poi:

1. APK firmato con la chiave del ristorante, con versione presa dal tag; la CI controlla che la firma sia quella giusta (`android/release-cert.sha256`).
2. Server con dentro l'app web e l'APK, per Intel/AMD e ARM.
3. Installer con dentro il server, provato su un Debian pulito.
4. Pubblicazione su GitHub: installer, APK e `SHA256SUMS`.

Servono due segreti del repository (Settings → Secrets and variables → Actions): `ANDROID_KEYSTORE_BASE64` (il file della chiave in base64) e `ANDROID_KEYSTORE_PASSWORD`. La chiave è PKCS12, quindi file e chiave hanno la stessa password; il nome della chiave (`simulatore`) non è un segreto.

Per fare una release: `git tag v3.0.0 && git push origin v3.0.0`.

Dalla 3.0.0 l'APK è firmato con una chiave nuova: sui dispositivi con una versione precedente l'app va disinstallata una volta. Usa sempre questa chiave per le versioni successive: con un'altra l'aggiornamento non si installa. GitHub non fa rileggere i segreti, quindi tieni una copia della chiave in un posto sicuro.
