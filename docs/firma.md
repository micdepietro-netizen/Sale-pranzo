# Firma

La chiave firma l'APK e le release che il server installa da solo.
I due segreti sono `ANDROID_KEYSTORE_BASE64` (il file della chiave in base64) e `ANDROID_KEYSTORE_PASSWORD`.
Stanno nell'environment `release`, non nei segreti del repository.
La chiave è PKCS12, quindi file e chiave hanno la stessa password.
Il nome della chiave (`simulatore`) non è un segreto.

Dalla 3.0.0 l'APK è firmato con una chiave nuova: sui dispositivi con una versione precedente l'app va disinstallata una volta.
Usa sempre questa chiave per le versioni successive: con un'altra l'aggiornamento non si installa.
Se la chiave cambia, anche il server va aggiornato a mano una volta.
GitHub non fa rileggere i segreti, quindi tieni una copia della chiave in un posto sicuro.
