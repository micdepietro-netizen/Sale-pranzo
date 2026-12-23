# Release

Si lavora solo su rami separati da `main`.
Il push di un ramo non avvia la CI.
La CI parte con un tag `vX.Y.Z`, ad esempio `v3.0.1` (minore e correzione fino a 99).
La release viene pubblicata quando la pull request viene fusa in `main`.

## Flusso di tutti i giorni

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
5. La CI fa i controlli, poi compila web, APK, server e installer.
   L'APK viene firmato con una chiave di prova usa e getta, solo per provare la firma.
   L'installer viene provato su un Debian pulito.
   L'aggiornamento automatico viene provato su un Debian con systemd, con un GitHub finto e una chiave usa e getta.
6. L'esito finale è il controllo `CI result`.
   Se servono altre modifiche, fai i commit e spingi il ramo: la CI riparte e la versione resta quella del tag.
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

## Se la CI fallisce o `main` è andato avanti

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

## Pull request di Dependabot

Dependabot propone le versioni nuove delle azioni usate dai workflow.
La CI parte da sola sui suoi rami.
La pull request si guarda e si fonde a mano.
La sua fusione non pubblica nessuna release.

## Impostazioni su GitHub, una volta sola

Le può fare solo `micdepietro-netizen`.

Prima del primo tag:

1. Permetti ad Actions di creare pull request (Settings → Actions → General).

Prima della prima fusione:

2. Crea l'environment `release` e limitalo al ramo `main` (Settings → Environments).
3. Inserisci lì i due segreti, poi cancella quelli del repository (Settings → Secrets and variables → Actions).

Dopo la prima CI verde:

4. Proteggi `main`: solo pull request, solo merge commit, `CI result` obbligatorio, ramo aggiornato, niente push forzati, nessuna eccezione per l'amministratore.

Finché il punto 4 non è fatto, si può ancora scrivere direttamente su `main`.

La chiave e i segreti: [Firma](firma.md).
