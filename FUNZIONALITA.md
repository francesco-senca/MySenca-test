# MySenca — Funzionalità

Guida a tutto ciò che l'applicazione fa, organizzata per ruolo. Per architettura, avvio locale e deploy vedi [README-mvc.md](README-mvc.md).

MySenca è la web app interna di Senca Senior Care per gestire il personale delle strutture e gli adempimenti privacy (GDPR). Il frontend è React, il backend Express. I dati stanno in **Notion**. Alcune operazioni (timbrature, ferie, turni, strutture, comunicazioni, email) passano da workflow **n8n**.

---

## Indice

1. [Ruoli e interfacce](#1-ruoli-e-interfacce)
2. [Accesso e sessione](#2-accesso-e-sessione)
3. [Dipendente](#3-dipendente)
4. [Gestione personale](#4-gestione-personale)
5. [Privacy](#5-privacy)
6. [Admin](#6-admin)
7. [Funzioni automatiche](#7-funzioni-automatiche)
8. [Sicurezza](#8-sicurezza)
9. [Mappa delle API](#9-mappa-delle-api)
10. [Limitazioni note](#10-limitazioni-note)

---

## 1. Ruoli e interfacce

| Ruolo | Interfaccia | A cosa serve |
|---|---|---|
| **Dipendente** | `DipendenteView` | Timbrare, vedere turni, chiedere ferie/ROL, leggere avvisi e documenti, segnalare eventi |
| **Gestione personale** (GP, "Ufficio personale") | `GestionePersonaleView` | Anagrafiche, timbrature, ferie, turni, avvisi, buste paga, strutture |
| **Privacy** | `PrivacyView` | Piano editoriale marketing e conformità privacy (incaricati, responsabili, amministratori di sistema, data breach) |
| **Admin** ("Amministratore") | `AdminView` | Utenze della web app, ticket, audit log, sicurezza delle dipendenze |

- Ogni utente ha un **ruolo principale** più eventuali **ruoli aggiuntivi**.
- Chi ha più ruoli sceglie all'accesso con quale interfaccia entrare ("Con quale interfaccia vuoi entrare?"). Può cambiarla in qualsiasi momento con il pulsante di cambio ruolo, senza rifare il login.
- I permessi lato server valgono per **l'insieme dei ruoli** dell'utente, non solo per l'interfaccia aperta in quel momento.

---

## 2. Accesso e sessione

### Login
- Si accede con username e password. Lo username non distingue maiuscole e minuscole.
- **"Ricordami"**: la sessione dura 30 giorni, invece di 12 ore.
- Il messaggio d'errore è sempre lo stesso ("Credenziali non valide."). Non rivela se l'utente esiste, è bloccato o ha il secondo fattore.
- Dopo 3 tentativi errati l'account viene **sospeso temporaneamente**. La sospensione dura 15 minuti, poi 30, 60 e così via fino a un massimo di 24 ore. Si sblocca da solo e non chiude le sessioni già aperte.
- Un'utenza **bloccata** (decisione dell'Admin) o **disattivata** non può entrare. Il motivo viene mostrato solo a chi ha inserito la password corretta.

### Autenticazione a due fattori (TOTP)
- È facoltativa e si attiva con un'app di autenticazione (QR code oppure chiave manuale).
- Il riquadro di configurazione è disponibile in **tutte le interfacce**: Profilo del Dipendente e Home di Gestione personale, Privacy e Admin. Agisce sempre sull'account collegato.
- Con il TOTP attivo il login diventa: password, poi codice a 6 cifre, da inserire entro 5 minuti. Ogni codice si può usare una sola volta.
- Per disattivarlo serve un codice valido.
- Se un utente perde il telefono, un Admin può azzerargli il TOTP togliendo la spunta "TOTP Attivo" sulla sua riga Utenti in Notion.

### Sblocco rapido (Face ID / impronta)
- Dopo un login con "Ricordami", sui dispositivi compatibili l'app propone lo sblocco biometrico (WebAuthn).
- Alle aperture successive compare la schermata "Bentornato" con "Sblocca con Face ID / impronta". In alternativa si può usare username e password.

### Dispositivi autorizzati
- Ogni utente entra solo dai dispositivi autorizzati per lui. La funzione ha tre modalità: **spenta**, **osservazione** (registra i dispositivi ma non blocca nessuno) e **blocco**.
- Per **Admin, Gestione personale e Privacy** ogni dispositivo va approvato da un Admin. Per il **Dipendente** il primo dispositivo è autorizzato in automatico, i successivi vanno approvati. Chi ha più ruoli segue la regola più severa.
- Da un dispositivo non autorizzato, anche con le credenziali giuste, compare un avviso e la sessione non parte. Dopo l'approvazione si accede di nuovo.
- "Dispositivo" significa **browser**: cambiare browser, usare la navigazione in incognito o cancellare i cookie richiede una nuova approvazione.
- Su un dispositivo condiviso serve un'autorizzazione per ogni persona.
- Se nessun Admin riesce più a entrare, si imposta `Stato` = "Autorizzato" sulla riga del dispositivo in Notion, togliendo la spunta "Approvazione automatica", oppure si torna a `DISPOSITIVI_MODALITA=osserva`.

### Scadenza e revoca
- Allo scadere del token compare "La sessione è scaduta. Accedi di nuovo."
- Se un account viene disattivato o bloccato, i suoi token smettono di funzionare entro pochi secondi, senza aspettare la scadenza naturale.

---

## 3. Dipendente

Navigazione in basso con **Home · Timbra · Turni · Profilo**. In alto ci sono le schede **Home · Ferie/ROL · Informazioni**.

### Home
- Saluto e prossimo turno.
- Riepilogo della settimana: ore lavorate e ore residue del mese.
- Accesso rapido a Comunicazioni (Avvisi), Documenti, Contatti e segnalazioni.

### Timbratura con GPS
- Si sceglie la struttura e si preme **"Timbra Entrata"**. L'app rileva la posizione e la accetta solo se si è entro il **raggio di timbratura** della struttura, impostato dal GP in metri.
- All'uscita (**"Timbra Uscita"**) la posizione viene ricontrollata e l'app calcola le ore lavorate.
- Un'entrata in corso viene ricordata anche se si chiude l'app: "Hai un'entrata in corso dalle ... Ricordati di timbrare l'uscita."
- **Timbratura dimenticata**: si inseriscono data, struttura, orari reali e un motivo facoltativo. La timbratura parte "Da approvare" e va all'ufficio del personale. Un'uscita dopo la mezzanotte viene calcolata correttamente.
- Elenco delle ultime timbrature, con il relativo stato di approvazione.

### Turni
- Turni in programma, presi dalla griglia turni compilata dal GP.

### Ferie / ROL
- Saldo in ore di ferie e ROL: maturate, godute, residue, maturazione mensile.
- **Nuova richiesta** di Ferie o di ROL: date di inizio e fine, ore richieste, note. La richiesta parte "In attesa".
- **Le mie richieste**: storico, con lo stato (In attesa, Approvata, Rifiutata).

### Comunicazioni (Avvisi)
- Avvisi inviati dal GP, con eventuale allegato o link.
- Aprendo un avviso viene registrata la **conferma di lettura**, se l'avviso la richiede.

### Documenti
- "I miei documenti": contratti, buste paga, certificati e altro, con il pulsante "Apri / scarica".
- **Documenti da firmare**: lo stato è indicato su ogni documento (Da firmare, Firmato in attesa di verifica, Firmato, Firma respinta).
  - Il dipendente scarica il documento, lo firma e lo ricarica con **"Carica documento firmato"**.
  - Il documento passa "In attesa di verifica" e torna a GP o Privacy per l'esito.
  - Se la firma viene respinta, si può ricaricare.
  - Il caricamento è consentito solo sui propri documenti e solo quando sono "Da firmare" o "Respinto".

### Informazioni e Contatti
- Informazioni aziendali e **Contatti utili**, presi da Notion.

### Profilo
- Dati anagrafici: nome, mansione, contratto, codice fiscale, data di nascita, email, telefono.
- Configurazione dell'**autenticazione a due fattori**.

### Segnala evento (privacy / data breach)
Modulo strutturato in sezioni:
- **Evento**: data, descrizione, area e sede, origine (interna, esterna, sconosciuta), causa (azione accidentale o intenzionale), testimoni.
- **È un data breach?** Se sì: tipo di violazione (confidentiality, integrity, availability), categorie di dati e di interessati coinvolti, quantità di dati, danni agli interessati, misure di sicurezza esistenti, informazioni aziendali coinvolte, responsabile degli asset.
- La segnalazione arriva al ruolo Privacy. L'autore è sempre l'utente collegato.

### Segnala un problema dell'app
- Ticket con titolo, categoria (Bug, Problema, Suggerimento) e descrizione. Arriva all'Admin.

---

## 4. Gestione personale

La Home ha delle schede rapide: **Dipendenti · Timbrature · Ferie/ROL · Turni · Avvisi · Buste paga · Strutture**.

### Dipendenti
- **Elenco** con ricerca per nome, cognome, username, mansione o struttura.
- **Scheda dipendente**:
  - contatti, contratto e username;
  - codice fiscale, matricola, date di nascita e assunzione, ore settimanali, stato attivo;
  - configurazione ferie/ROL (monte annuo e residui iniziali) e note.
- **Nuovo / Modifica anagrafica**: tutti i campi sopra, più una o più strutture di appartenenza.
  - Il residuo iniziale è il pregresso al 1° gennaio (o all'avvio del sistema).
  - Da lì il saldo matura mese per mese e scala in automatico con le richieste approvate.
- Se il dipendente non ha uno username, timbrature e documenti non vengono mostrati e compare un avviso. Lo username si assegna da **Admin → Da abilitare**.
- **Timbrature settimanali** (timesheet):
  - vista per settimana, con i totali;
  - **Aggiungi timbratura** e **Modifica**: la versione originale viene **archiviata** (resta conservata a norma di legge) e sostituita da quella corretta.
- **Esporta riepiloghi (PDF)**. Ogni PDF riporta data e ora di generazione.
  - Riepilogo **per struttura** del mese.
  - Riepilogo **mensile del dipendente**, con i totali.
  - Elenco delle timbrature **cancellate o modificate**, a uso legale.
- **Documenti del dipendente**:
  - carica un file o un link, scegliendo la categoria: Contratto, Busta paga, Certificato medico, Documento identità, Altro;
  - si può marcare il documento come **"da firmare"**: il flusso è "Da firmare", poi "In attesa di verifica", poi "Firmato" o "Respinto";
  - il GP approva o scarta la firma;
  - si possono eliminare documenti.

### Timbrature
- **Da approvare**: le timbrature con "Necessaria approvazione", ad esempio quelle dimenticate, con i pulsanti **Approva** e **Rifiuta**.
- **Storico** delle ultime timbrature, con il loro stato. Ogni timbratura si può **archiviare**: non viene cancellata.

### Ferie / ROL
- Richieste pendenti di tutti i dipendenti, con i pulsanti **Approva** e **Rifiuta**.

### Turni
- **Quadro turni**: una griglia per struttura e figura professionale, in cui si assegna un turno a ogni dipendente per ogni giorno.
- **Legenda turni**: si creano, modificano ed eliminano i tipi di turno (codice, descrizione, orario di inizio e fine, ad esempio "M — Mattina 07:00–14:00").

### Comunicazioni (Avvisi)
- **Nuova comunicazione**: titolo, messaggio, allegato (file su Notion oppure link a Drive o Nextcloud), eventualmente senza conferma di lettura.
- **Destinatari** filtrabili per struttura e/o ruolo. Con entrambi i filtri l'avviso arriva solo a chi li soddisfa tutti e due.
- **Inviate**: storico degli avvisi, con **chi ha letto** ogni avviso.

### Buste paga — caricamento massivo
- Si selezionano più file insieme. L'app assegna ogni file al dipendente giusto in base al nome del file, che deve contenere lo **username** o la **matricola** (ad esempio `m.rossi_maggio.pdf`).
- Prima dell'invio mostra l'esito per ogni file: dipendente riconosciuto, dipendente senza username, file non riconosciuto, file troppo grande.
- Il mese di riferimento è facoltativo.
- Ogni file finisce nel fascicolo del dipendente come documento di tipo "Busta paga".

### Strutture
- Per ogni struttura: nome, indirizzo, città, committente, referente, telefono, email, **coordinate GPS** e **raggio di timbratura** in metri, stato attiva o non attiva.
- Si possono creare nuove strutture e modificare quelle esistenti.

---

## 5. Privacy

Navigazione con **Home · Lista · Calendario · Privacy**.

### Marketing (piano editoriale)
I contenuti sono letti da Notion: in quest'area si consultano soltanto, non si modificano.
- **Home (dashboard)**:
  - contatori dei contenuti per stato (Idee, In lavorazione, Pronti, Pubblicati);
  - status marketing e status privacy;
  - filtro "tutto / marketing / privacy".
- **Lista**: i contenuti filtrabili per stato (Idea, In lavorazione, Pronto, Pubblicato, Archiviato) e per canale (Instagram, LinkedIn, Facebook, Sito web, Newsletter, TikTok, Altro).
- **Calendario**: vista mensile del piano editoriale.

### Area Privacy (conformità GDPR)

**Incaricati al trattamento**
- Elenco con lo stato della nomina (firmati o non firmati) e i contatori.
- **Dipendenti mancanti**: i dipendenti non ancora incaricati, da selezionare e creare in blocco. Non tutti devono esserlo per forza.
- Per ogni incaricato si può segnare la nomina come firmata e gestire i documenti.
  - Serve che l'incaricato sia collegato a uno username.
  - I documenti funzionano come quelli del GP, con il flusso di firma.

**Segnalazioni e Data Breach**
- Le segnalazioni inviate dai dipendenti, con tutti i dettagli dell'evento e del data breach.
- Ogni segnalazione ha uno **stato**: Aperto, In gestione, Chiuso.
- Si possono indicare il **responsabile della gestione**, le **misure adottate** e delle **note interne**.

**Status lavori privacy (Kanban)**
- Una checklist degli interventi di conformità: intervento da effettuare, luogo o riferimento, stato.
- Ogni intervento ha un **log di avanzamento** ("Note e soluzioni"), a cui si aggiungono aggiornamenti.

**Responsabili al trattamento** (fornitori esterni)
- Anagrafica: nome o ragione sociale, attività svolta, indirizzo, email, data di invio, note interne.
- Più documenti per responsabile, con il flusso di firma: carica, ricevi il documento firmato, poi "Salva (firma valida)" o "Scarta".
- Si possono creare, modificare ed eliminare responsabili.

**Amministratori di sistema**
- Anagrafica: nome, tipo (interno o esterno), società, mansione, email, data nomina, note.
- Per un **interno**, alla creazione la **nomina viene inviata in automatico via email**, usando l'ultimo modello caricato in "Documentazione privacy".
- Per un **esterno** la nomina è implicita nel contratto e non parte nessun invio.

**Documentazione privacy** (modelli)
- Si caricano i modelli usati negli invii automatici: nuovi dipendenti, incaricati, amministratori interni.
- Sostituire un modello lo rende quello in vigore.
- Il badge **"Aggiornamento non ancora inviato"** indica un modello aggiornato dopo l'ultimo invio massivo.
- **Invia aggiornamento** spedisce il modello a tutti. **Invia ai mancanti** lo spedisce a chi non l'ha ancora ricevuto, con tracciamento persona per persona.

---

## 6. Admin

Navigazione con **Home · Da abilitare · Utenti · Ticket**. Dalla Home si raggiungono anche **Audit Log** e **Sicurezza**.

### Da abilitare
- Elenco dei dipendenti in anagrafica che non hanno ancora un'utenza.
- **Assegna accesso**:
  - si sceglie username, ruolo principale, eventuali ruoli aggiuntivi ed email;
  - il sistema genera una password e mostra le credenziali;
  - se è stata indicata un'email, le credenziali vengono inviate anche via email.

### Utenti web app
- Ricerca per username o email.
- Si possono **cambiare i ruoli** (principale e aggiuntivi), **sbloccare** un'utenza bloccata, **disattivare** e **riattivare** un'utenza o **eliminarla**.
- La disattivazione chiude subito le sessioni aperte e conserva ruoli, password e dispositivi. Non si può disattivare la propria utenza.

### Dispositivi
- Elenco dei dispositivi registrati, con utente, stato, prima registrazione e ultimo login. Quelli in attesa sono in cima; il loro numero compare nella Home.
- Si possono **autorizzare**, **rifiutare** o **revocare**. In modalità blocco la revoca ha effetto subito, anche sulle sessioni aperte.
- Non si può revocare il dispositivo che si sta usando.
- Eliminando un'utenza vengono rimossi anche i suoi dispositivi.

### Ticket
- Le segnalazioni di problemi dell'app inviate dagli utenti.
- Stato del ticket (Nuovo, In lavorazione, Risolto) e **note interne**.

### Audit Log
- Registro di tutte le operazioni: login, accessi falliti, letture, creazioni, modifiche, cancellazioni. Per ognuna riporta utente, ruolo, risorsa, dettaglio e IP.
- Si può filtrare per utente e per tipo di azione.
- **Catena hash**: ogni record contiene l'hash del record precedente (SHA-256).
- **"Verifica integrità catena"** rileva record alterati o cancellati. In caso di anomalia mostra i link diretti ai record Notion coinvolti.

### Backup timbrature
- Copia automatica giornaliera delle timbrature in un archivio esterno a Notion, conservata per **almeno 10 anni** e protetta da modifica e cancellazione.
- La prima copia comprende tutto lo storico, le successive ciò che è stato creato o modificato. Ogni versione salvata resta disponibile, anche se la timbratura viene poi corretta o cancellata da Notion.
- La posizione GPS **non** viene copiata.
- La schermata mostra gli ultimi backup, gli errori e i ritardi oltre 48 ore. **"Esegui backup ora"** ne avvia uno. **"Verifica"** scarica una copia e controlla che sia integra e leggibile.
- Se il backup non è configurato, la schermata indica cosa manca.

### Sicurezza — vulnerabilità delle dipendenze
- Risultato dell'ultimo controllo automatico settimanale (GitHub Actions + `npm audit`) su backend e frontend, con i conteggi per gravità e i dettagli.
- **Storico** dei controlli.

---

## 7. Funzioni automatiche

| Funzione | Quando | Cosa fa |
|---|---|---|
| **Rotazione password** | ogni 24 ore (il primo controllo parte 24 ore dopo l'avvio del server) | Le utenze attive con la password più vecchia di **90 giorni** ricevono una nuova password generata, inviata via email |
| **Backup timbrature** | ogni giorno (controllo ogni ora, recupera i ritardi) | Copia cifrata nell'archivio esterno, conservata almeno 10 anni; avviso via email se non riesce |
| **Controllo vulnerabilità** | ogni lunedì alle 6:00 UTC e a ogni push su `main` | `npm audit` su backend e frontend; il report va nella sezione Admin → Sicurezza |
| **CI di build** | a ogni push su `main` e su ogni PR | Typecheck e build di backend e frontend, più la build dell'immagine Docker |
| **Revoca delle sessioni** | continua | Gli account disattivati o bloccati perdono l'accesso entro pochi secondi |
| **Email** | eventi | Credenziali nuove, rotazione password, nomine e documenti privacy, tramite i webhook n8n (Outlook) |

---

## 8. Sicurezza

- **Password** salvate con hash PBKDF2 e salt casuale, confrontate a tempo costante. Non sono mai salvate in chiaro.
- **Sessioni**: JWT firmato dal server e verificato a ogni chiamata.
- **Dispositivi autorizzati**: identificativo casuale in un cookie `HttpOnly`; su Notion si salva solo l'hash. In modalità blocco il token vale solo sul dispositivo su cui è stato emesso.
- **Autorizzazione per ruolo** applicata dal backend, non solo nascosta nell'interfaccia.
- **Isolamento dei dati**: un Dipendente vede e modifica solo i propri dati. Lo username viene preso sempre dal token, mai da quello inviato dal client.
- **Cifratura** (AES-256-GCM, chiave `ENCRYPTION_KEY`) dei campi sensibili su Notion:
  - segnalazioni e data breach: descrizione, dettagli della violazione, testimoni, misure, note;
  - status lavori: intervento, note, luogo;
  - ticket: descrizione e note;
  - responsabili: attività, indirizzo, note;
  - segreto TOTP.
- **Protezioni HTTP**:
  - helmet e Content Security Policy;
  - CORS limitato alle origini configurate;
  - **rate limiting** per IP, più stretto su login e TOTP;
  - cache HTTP disattivata sulle API.
- **Upload**: sono ammessi solo PDF, immagini (png, jpg, gif, webp), doc, docx, xlsx e txt. Estensione e tipo dichiarato devono coincidere.
- **Webhook n8n** autenticati con un segreto condiviso (header `X-MySenca-Secret`).
- **Audit log** a prova di manomissione, grazie alla catena hash.

---

## 9. Mappa delle API

Tutte le rotte sono sotto `/api` e richiedono un token, tranne `health`, `auth/*` e `security-audit/ingest`.

| Rotta | Ruoli | Funzioni |
|---|---|---|
| `GET /health` | pubblica | Stato del server |
| `POST /auth/login`, `/auth/totp-verify` | pubblica | Login e secondo fattore |
| `POST /security-audit/ingest` | segreto GitHub | Riceve il report settimanale |
| `/totp` | qualsiasi utente | status, setup, confirm, disable del **proprio** TOTP |
| `/turni`, `/contatti` | qualsiasi utente | Turni e contatti utili |
| `/miei-documenti` | Dipendente | Elenco dei **propri** documenti, carica firmato (solo sui propri documenti "Da firmare" o "Respinto") |
| `/dipendenti` | Admin, GP | Elenco, senza username, salva anagrafica |
| `/utenti` | Admin | Elenco, crea, elimina, riattiva, ruoli |
| `/backup-timbrature` | Admin | Stato, esegui, verifica |
| `/dispositivi` | Admin | Elenco, cambio di stato |
| `/ticket` | Admin | Elenco, crea, stato, note |
| `/audit` | Admin | Elenco, verifica catena, evento |
| `/security-audit/ultimo`, `/storico` | Admin | Report vulnerabilità |
| `/documenti` | GP, Privacy | Elenco, in lavorazione, crea, carica firmato, verifica firma, elimina |
| `/posts` | Privacy | Piano editoriale |
| `/incaricati` | Privacy | Elenco, firmato, mancanti, crea selezionati |
| `/segnalazioni` | Privacy | Elenco, crea, stato, gestione |
| `/status-lavori` | Privacy | Elenco, stato, nota |
| `/responsabili` | Privacy | CRUD, carica documento, carica firmato, verifica firma |
| `/amministratori` | Privacy | CRUD |
| `/documentazione-privacy` | Privacy | Elenco, mancanti, carica, invia aggiornamento, invia ai mancanti |
| `/proxy/*` → n8n | Dipendente, GP | Self-service: `timbra`, `timbrature-read`, `profilo`, `ferie-saldo`, `ferie-lettura`, `ferie-richiesta`, `documenti-lista`, `comunicazioni-lista`, `comunicazione-letta`, `segnalazione`, `app-ticket`, `strutture` |
| `/proxy/*` → n8n | solo GP | `timbratura-update`, `turni-griglia`, `turni-scrivi`, `legenda-read`, `legenda-scrivi`, `gp-strutture`, `struttura-salva`, `ferie-update`, `comunicazione-crea`, `comunicazione-letture`, `documento-carica`, `gp-timbrature`, `gp-ferie` |

---

## 10. Limitazioni note

Punti emersi durante la stesura di questo documento, verificati sul codice:

- **Stato in memoria**: la sospensione dopo i tentativi falliti e la cache dell'audit log si azzerano al riavvio. Il backend deve girare su **una sola istanza** (`WEB_CONCURRENCY=1`).
- **Nessun test automatico**: la CI verifica solo che il codice compili.
