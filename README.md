# Money Manager Web

PWA local-first per finanze personali, senza database finanziario del gestore. Versione in sviluppo: non utilizzare come unica copia di dati reali prima di verificare i test e il ripristino.

## Funzioni
- Movimenti, conti multivaluta (nessuna conversione automatica), trasferimenti, categorie, budget mensili e statistiche.
- Spese pianificate e ricorrenti con conferma esplicita, registri di gruppo personali (quote uguali, percentuali, fisse, cassa comune, rimborsi).
- IndexedDB con archivio AES-GCM e migrazione automatica dell'archivio web precedente.
- CSV movimenti con deduplicazione per contenuto e importazione bancaria CSV/XLSX con mapping, anteprima, fogli multipli, validazione e conferma. Formule XLSX ignorate. Convenzione importi a due decimali per tutte le valute, come il parser Android; nessun cambio automatico.
- Backup cifrati web e importazione unidirezionale MMB Android v1/v2 con report degli eventi non supportati.
- Sync a eventi immutabili via WebDAV o Google Drive appDataFolder; connessione in memoria, ogni 60 secondi a pagina aperta.

## Avvio
Node 22 per i test: npm test. Per sviluppo: npm start, poi http://localhost:8080. Produzione: HTTPS statico. Nessun pacchetto runtime.

## Limiti
Non è una replica completa di Android: il protocollo web di gruppo è distinto e il bridge nativo copre solo un sottoinsieme in uscita. I backup Android vengono autenticati con GCM ma non viene verificata ogni firma originale. La proiezione non garantisce tutte le invarianti del processore Android. La cronologia conserva le versioni per recupero manuale. L'importazione segnala tipi non convertiti e richiede conferma. Nessuna cancellazione sicura forense garantita. Il provider cloud osserva metadati, tempi e dimensioni; il gestore dell'hosting può alterare codice e Google Identity è codice di terzi. Il provider non deve essere controllato dal gestore. Non è una garanzia legale di assenza di trattamento dati.

Vedi DEPLOY.md e SECURITY.md.

## Condivisione e rilascio
Copia cifrata di un singolo gruppo (.mmgroup), senza conti personali; l'import crea una nuova copia, non un gruppo collaborativo. Blocco automatico dopo inattività e rotazione passphrase locale. `npm run build` produce `dist/` con manifest SHA-256; CI allega il pacchetto statico solo dopo i test.

### Collaborazione firmata (beta)
Spazi separati dai gruppi personali, inviti con verifica impronte ECDSA P-256, ruoli amministratore/membro/sola lettura, proposte e stati firmati cifrati e approvazione amministratore. Scambio manuale di file oppure sincronizzazione automatica su WebDAV condiviso, senza backend del gestore. Identità e spazi sono cifrati nell'archivio locale ma esclusi dal sync personale e dal backup movimenti: esportare il backup identità separato. Il protocollo di gruppo web resta distinto dalle firme native Android. La revoca impedisce nuove proposte accettate dall'amministratore, non cancella copie già ricevute; ruotare la passphrase per la riservatezza futura.

CI: build statico con checksum e service worker revisionato, collaudi browser su percorso relativo e workflow collaborazione con due profili indipendenti. WebKit automatizzato non equivale a test iPhone reale.

Collaborazione automatica: cartella WebDAV condivisa separata per gruppo, polling ogni 30 secondi a pagina aperta, coda proposte cifrata nel vault, stati immutabili firmati, approvazione amministratore esplicita. Una connessione gruppo attiva per sessione; scambio manuale ancora disponibile.

## P2P Android nativa (beta)
Bridge locale Python con TLS reciproco, autenticazione nativa v2, verifica firme, integrazione PWA loopback ogni 30 secondi e alternativa file cifrato. Riceve gli eventi Android supportati e può inviare nuovi movimenti personali senza conto. Patch di associazione APK separata. Vedi [native-bridge/README.md](native-bridge/README.md). Non è compatibilità completa bidirezionale e non richiede un backend del gestore.
