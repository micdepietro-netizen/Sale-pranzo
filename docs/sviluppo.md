# Sviluppo

## Struttura del codice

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

`scripts/update-e2e.sh` prova l'aggiornamento automatico su un Debian con systemd (servono Docker, Go e OpenSSL).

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

3. Dalla cartella principale `npm run build`, poi da `android/`: `gradle assembleRelease -PappVersion=3.0.1 -PappVersionCode=30001`. La build copia `web/dist/index.html` e `web/dist/config.html` negli asset.
4. L'APK è in `android/app/build/outputs/apk/release/app-release.apk`.
