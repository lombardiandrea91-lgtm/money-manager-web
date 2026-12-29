# Deployment e configurazione cloud

## Esecuzione locale
Node.js 22: `npm test`, `npm run check`. Avvia `npm start` e apri http://localhost:8080. localhost è considerato contesto sicuro dai browser.

## Hosting
Pubblica esclusivamente index.html, style.css, app.js, model.js, crypto.js, vault.js, android.js, sync.js, csv.js, bank.js, xlsx.js, sw.js, manifest.webmanifest e le tre icone. HTTPS obbligatorio. Non pubblicare backup, credenziali o dati utenti. Configura header di sicurezza, in particolare CSP e Referrer-Policy (anche presenti nell'HTML), X-Content-Type-Options nosniff e protezione framing. Non aggiungere analytics o tracker.

GitHub Pages: Settings → Pages → Source: GitHub Actions. Il workflow di deployment è manuale e dipende dal piano GitHub; non rendere pubblico il repository per aggirare il limite senza autorizzazione. Alternativa: hosting statico collegato al repository privato. Testa l'origine definitiva prima di aggiungere dati reali. Lo storage del browser dipende dall'origine; usa backup cifrato per migrare a un altro dominio.

## Google Drive
1. Google Cloud Console: crea/seleziona un progetto, abilita Google Drive API.
2. Configura la schermata consenso OAuth (utenti di test se necessario).
3. Crea OAuth Client ID tipo Web application. Aggiungi l'origine HTTPS effettiva nelle Authorized JavaScript origins (non un path); per sviluppo http://localhost:8080.
4. Usa lo scope https://www.googleapis.com/auth/drive.appdata. Nessun client secret nel browser. La cartella applicativa è nascosta nella normale UI Drive e appartiene all'account autorizzante.
5. Inserisci il client ID nell'app. Autorizza lo stesso account e lo stesso progetto OAuth su entrambi i dispositivi. Scegli una passphrase di sync forte e identica. Al termine della durata del token, riconnetti. Non riutilizzare archivi di utenti diversi sullo stesso browser.
6. Verifica test in due browser, aggiunte simultanee, offline e cancellazioni, password sbagliata, token scaduto, recupero da backup.

Riferimenti: https://developers.google.com/workspace/drive/api/guides/appdata e https://developers.google.com/identity/oauth2/web/guides/use-token-model.

## WebDAV / Nextcloud
Crea una cartella dedicata vuota, usa password applicativa revocabile e URL HTTPS finale (senza redirect). Il server controllato dall'utente deve permettere CORS per l'origine esatta dell'app, metodi PROPFIND, GET, PUT, OPTIONS e header Authorization, Depth, Content-Type, If-None-Match. Deve onorare PUT condizionale atomico con If-None-Match: *. Non mettere un proxy del gestore davanti alle richieste. Stessa cartella e passphrase sui due dispositivi.

## Checklist pubblicazione
Eseguire CI, smoke test desktop e mobile, installazione iOS/Android, sync live con entrambi i provider, import di un backup MMB reale di test e ripristino web, verifica privacy e sicurezza. Non usare dati finanziari reali prima del completamento.

## Pacchetto statico verificato
`npm run build` genera `dist/` con allowlist dei file pubblici e SHA256SUMS. Scarica `money-manager-web-static` dall'ultima esecuzione CI riuscita. Puoi distribuire tale cartella su hosting HTTPS senza backend. Per preconfigurare Google OAuth, crea la variabile Actions **GOOGLE_OAUTH_CLIENT_ID** in Settings → Secrets and variables → Actions → Variables; il client ID è pubblico, non inserire un client secret. In locale puoi passare la stessa variabile d'ambiente al build. Avvia il workflow Pages solo dopo l'attivazione di Pages; non cambiare visibilità del repo.
