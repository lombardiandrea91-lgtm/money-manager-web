
# Android native bridge (beta)

Il bridge locale Python 3.11+ implementa il protocollo Android v2: framing TCP, inventario META/MISSING/EVENTS/ACK, TLS reciproco con pin SPKI, challenge ECDSA SHA-256 e verifica delle firme native. Il bridge ha una chiave distinta, cifrata su disco, lo stesso user ID del telefono e un nuovo device ID. Non occorre estrarre la chiave privata Android.

## Preparazione Android

1. Esegui un backup cifrato nell'APK e lavora su una copia separata dei sorgenti Android originali.
2. Applica la patch da questo repository: `python native-bridge/apply_android_patch.py /percorso/checkout-android`. Aggiunge associazione con impronta verificata, revoca locale e ascolto P2P di 120 secondi.
3. Compila con Android SDK e Gradle (es. `./gradlew assembleDebug` per un test). Per aggiornare un'installazione esistente occorre la stessa chiave di firma del pacchetto installato; non disinstallare per aggirare un errore di firma.
4. Apri **P2P web · associa PC** e copia il JSON pubblico del telefono in `phone.json` sul PC. Verifica l'impronta SHA-256 direttamente sul telefono.

## Preparazione PC

```sh
python -m venv .venv
# Attiva il virtualenv
pip install -r native-bridge/requirements.txt
python native-bridge/bridge.py init --user UUID_UTENTE_ANDROID
python native-bridge/bridge.py trust --peer phone.json --fingerprint IMPRONTA_VERIFICATA
python native-bridge/bridge.py identity
```

Incolla il JSON pubblico del bridge sul telefono e inserisci la sua impronta confrontata separatamente. Per firme storiche di altri dispositivi approva sul PC anche le loro chiavi pubbliche verificate. Non ignorare chiavi mancanti.

## PWA locale e sincronizzazione automatica

```sh
npm run build
python native-bridge/bridge.py serve --device UUID_DEVICE_ANDROID --host IP_ANDROID --allow-push
```

Il flag --allow-push è facoltativo e richiede conferma esplicita sul terminale. Senza di esso, solo ricezione. Apri http://127.0.0.1:8765/ (origine IndexedDB distinta dalla web app online: se necessario importa un backup web). Avvia l'ascolto Android, poi Archivio → P2P Android → Connetti. Sync ogni 30 secondi a pagina aperta e archivio sbloccato. Il telefono deve essere raggiungibile durante la finestra di ascolto. Il bridge accetta richieste solo su loopback, Host e Origin esatti, con token per sessione e senza CORS.

La LAN usa TCP 43871; discovery opzionale `python native-bridge/bridge.py discover` (UDP 43870) mostra candidati non fidati. Usa TCP su una rete Wi-Fi Direct già costituita dal sistema operativo; il bridge non negozia gruppi Wi-Fi Direct. Su Linux è disponibile anche l'opzione `--bluetooth MAC --channel CANALE_RFCOMM` invece di --host, dopo pairing OS e ricerca SDP del servizio 7b4d6f6e-6579-4d61-6e61-676572500001. Entrambi i trasporti radio sono da collaudare su hardware.

## Alternativa CLI/file

```sh
python native-bridge/bridge.py sync --device UUID_DEVICE_ANDROID --host IP_ANDROID --out transfer.mmpeer
```

Importa .mmpeer nell'archivio web: è un contenitore MMB v2 autenticato, senza chiave di recupero. Non ripristinarlo come identità Android. Per inviare movimenti web, esporta .mmout in Archivio e aggiungi --push export.mmout al comando; conferma SEND. Nessun file in chiaro.

## Ambito e limiti

- Ingresso: eventi nativi visibili al peer e firmati con chiavi approvate, convertiti dal parser Android esistente, con report dei tipi non supportati. Il bridge verifica le firme e la revoca ma non riesegue tutte le regole del processore Android: il telefono è la fonte autorizzativa.
- Uscita: **solo creazione di nuovi movimenti personali senza conto**, UUID stabile come ID nativo, con firma del device bridge. Non converte modifiche/cancellazioni web, conti, budget, trasferimenti o gruppi web. Nessuna riscrittura di eventi già presenti.
- L'adattatore richiede il processo locale: il browser pubblico non apre TCP, RFCOMM o Wi-Fi Direct direttamente. Non sostituisce la sync cloud personale.
- Collaudo eseguito in JVM con TlsPeerConnection, PeerAuthenticator, SyncWireCodec, AuthenticatedPeerHandler ed EventDigest originali, store di test in memoria, TLS reciproco e round trip di due eventi sintetici. tests/verify_kotlin.py permette di ripeterlo con sorgenti originali e classpath Kotlin coroutines/BouncyCastle. Test Python CI: firma Kotlin, pinning, cifratura e API loopback. Non è un test Room o APK installato; build/firmatura Android e dispositivi fisici restano da verificare.
