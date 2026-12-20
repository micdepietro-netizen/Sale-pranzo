# Sale-pranzo

Simulatore per l'occupazione delle tre sale da pranzo del ristorante: **Saletta**, **Rettangolare** e **Quadrata**, disegnate in scala con le misure rilevate in sala.

## Cosa fa

- Pianta in scala delle tre sale, con zoom e quote in cm tra tavoli e muri.
- Tavoli da 80 × 80 cm componibili: in linea, a L o a U (ferro di cavallo), con o senza capotavola.
- Controllo degli spazi: passaggio tra le sedie, passaggio sul lato, spazio dietro le sedie contro il muro, corsia dagli ingressi. Le regole da festa hanno valori a parte.
- Elenco dei tavoli da disporre (prenotazioni), ordinabile, con disposizione automatica: gruppi divisi su più tavoli della stessa sala, Quadrata a file orizzontali, tavoli fissi e zone da lasciare libere.
- Simulazione della serata nel tempo con grafico di occupazione e barre per tavolo.
- Serate salvate; nell'app Android si possono condividere tra dispositivi tramite un file (ad esempio su OneDrive).
- Stampa della disposizione (pianta ed elenco).

## Struttura

- `index.html`: l'applicazione completa, una pagina HTML senza dipendenze. Si apre anche in un browser.
- `android/`: app Android che mostra `index.html` in una WebView, con stampa e collegamento al file dei salvataggi.

## Creare l'APK

Servono Java 17, Gradle 8.x e l'Android SDK (piattaforma 34, build-tools 34).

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
4. Da `android/`: `gradle assembleRelease`. La build copia `index.html` negli asset.
5. L'APK è in `android/app/build/outputs/apk/release/app-release.apk`.

## Serate condivise tra dispositivi (app Android)

Le serate salvate si condividono tramite un file JSON scelto con il selettore di file di Android.

- **OneDrive:** il selettore di Android non permette di creare file su OneDrive. Crea dal PC un file vuoto `serate-simulatore.json` nella cartella OneDrive, poi nell'app premi «Collega file esistente» e scegli quel file. Fai lo stesso su ogni dispositivo.
- **Google Drive:** funziona anche «Crea nuovo file».

Per cambiare posto: «Scollega», poi collega il nuovo file. L'app unisce le serate in base all'ora di salvataggio; le eliminazioni si propagano.
