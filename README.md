# Growth Planner

App personale per finanze, agenda, abitudini, obiettivi e diario. È una single-page app Vue 3,
installabile su telefono e computer (PWA), pubblicata su Vercel con il piano gratuito.

## Come è fatta

```
browser (Vue 3 + Pinia, PWA)
  │
  ├── /api/*  → funzioni Vercel in api/      → gestori in server/
  │                                             ├── Google Drive (buste paga) e quotazioni
  │                                             └── login: token dell'app → sessione Supabase
  │
  └── Supabase (Postgres, Row Level Security)   ← agenda, obiettivi, abitudini, diario, finanze, buste paga
```

| Cartella | Contenuto |
|---|---|
| `src/app/` | struttura dell'app: router, login, navigazione (`shell/`), avvio della sincronizzazione (`sync/`) |
| `src/core/` | componenti UI (`ui/`), gesti con il dito (`gestures/`), stili e token di design, utilità, database (`db/`: client e motore di sincronizzazione) |
| `src/modules/<modulo>/` | un modulo per cartella: `domain/` (logica pura e testata), `data/`, `store/`, `components/`, `views/` |
| `api/` | funzioni serverless di Vercel, una per file: solo l'aggancio al gestore in `server/` |
| `server/` | gestori delle API indipendenti dal runtime (`vercel.ts` li adatta), con i loro test |
| `supabase/migrations/` | schema del database, un file SQL per modifica |
| `docs/apps-script/` | il ponte Apps Script da incollare nel foglio Google |

## In locale

```
npm install
cp .env.example .env    # poi compila le variabili (spiegate nel file)
npm run dev             # http://localhost:5173, con le funzioni di api/ incluse
```

Il dev server esegue le funzioni di `api/` come farebbe Vercel, con le variabili del file `.env`:
non serve `vercel dev`.

| Script | Cosa fa |
|---|---|
| `npm run dev` | app e API in locale |
| `npm run build` | controllo dei tipi e build di produzione (in `dist/`, con service worker) |
| `npm run preview` | serve la build di produzione (senza API) |
| `npm run typecheck` | solo controllo dei tipi |
| `npm run lint` | ESLint: solo regole che trovano errori, niente regole di stile |
| `npm test` | test con Vitest (dominio e server) |
| `npm run google:auth` | ottiene il refresh token OAuth per Google Drive e Calendar |
| `npm run pwa:icons` | rigenera le icone dell'app da `public/favicon.svg` |

GitHub esegue lint, test e build a ogni push su `main` (`.github/workflows/ci.yml`).

> Su Windows lancia i test da PowerShell o dal terminale di VS Code. Da Git Bash il percorso
> del disco può arrivare sia come `C:\` sia come `c:\`: Node carica allora due copie di Vitest
> e tutti i test falliscono con «Cannot read properties of undefined (reading 'config')».

## Login e database

- **Login:** un solo token (`APP_ACCESS_TOKEN`), chiesto nella pagina di accesso e ricordato dal
  browser. Il server lo verifica (`server/access.ts`) in ogni API.
- **Database:** Supabase, piano gratuito. Con il token giusto `server/auth.ts` accede come utente
  proprietario (`SUPABASE_OWNER_EMAIL` / `SUPABASE_OWNER_PASSWORD`) e passa la sessione al browser,
  che legge e scrive solo le proprie righe grazie alla Row Level Security. La chiave segreta di
  Supabase non serve e non va messa da nessuna parte.
- **Schema:** i file in `supabase/migrations/` si applicano in ordine dal SQL Editor di Supabase.
  Se un giorno si passa alla CLI, prima segnare come applicati quelli già eseguiti:
  `npx supabase migration repair --status applied <versione>…`.

### Sincronizzazione

`src/core/db/tableSync.ts` collega lo stato di un modulo (store Pinia) alle sue tabelle. Ogni modulo
dichiara come lo stato diventa righe e viceversa (es. `src/modules/habits/sync.ts`); gli store
continuano a modificare lo stato come sempre. A ogni modifica partono solo le righe cambiate; senza
rete restano in coda sul dispositivo. Rileggendo vince il database, riga per riga, tranne le modifiche
ancora in coda. Nel browser resta una copia compressa per aprire l'app subito e senza rete.

### Google Calendar

`server/googleCalendar.ts` (`/api/agenda/google`) usa le stesse credenziali OAuth di Drive:
- **Impegni → Google:** qualche secondo dopo ogni modifica l'app manda task ed eventi al calendario
  «Growth Planner» del tuo account (creato da solo la prima volta). Il server tocca solo gli eventi cambiati,
  riconoscendoli da una proprietà privata; quelli aggiunti a mano in quel calendario restano. Si modifica
  dall'app: le modifiche fatte su Google a quegli eventi vengono sovrascritte.
- **Google → app:** gli eventi degli altri calendari visibili compaiono in sola lettura in «Oggi» e nel Calendario.

Per attivarlo: abilita *Google Calendar API* nel progetto Google Cloud del client OAuth, rigenera il token con
`npm run google:auth` (ora chiede anche il permesso «calendar») e aggiorna `GOOGLE_OAUTH_REFRESH_TOKEN` in
`.env.local` e su Vercel. Lo stato del collegamento è in Agenda → Pianifica → Gestisci.

### Notifiche push

Promemoria sul telefono e sul computer anche ad app chiusa: **bere acqua** (a intervalli, finché non segni
l'obiettivo di bicchieri), **task di oggi** (un riepilogo al mattino con quelli in ritardo e gli eventi) e
**scadenze** (impegni con preavviso, obiettivi e tappe con una data). Si configurano dalla voce «Notifiche»
della barra laterale (su mobile: menu «Altro»); l'attivazione va fatta su ogni dispositivo.

Toccando una notifica si apre la parte giusta di «Oggi»: l'acqua apre l'Alimentazione, i task gli impegni del giorno
(sul telefono nel loro pannello). Sotto il testo ci sono dei pulsanti: **💧 Bevuto un bicchiere** e **✓ <task>** per i
primi due task da fare. Li esegue il server (`/api/notifications/action`) senza aprire l'app, con un token firmato che
vale solo per quell'azione e per 24 ore; poi la notifica mostra l'esito. Su iPhone i pulsanti non ci sono (Safari non
li supporta): si tocca la notifica.

Come funziona: il browser si iscrive al servizio push con la chiave pubblica VAPID e l'iscrizione va in
`push_subscriptions`. Ogni 10 minuti `pg_cron` di Supabase chiama `/api/notifications/dispatch` con
`CRON_SECRET`; il server (`server/notifications.ts`) legge preferenze e dati come utente proprietario,
calcola cosa è dovuto (`src/modules/notifications/domain/notify.ts`) e invia. `notification_log` evita i doppioni.

Per attivarle, una volta sola:
1. `npm run push:keys` → metti `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `CRON_SECRET` in `.env.local` e su Vercel, poi ripubblica.
2. Applica `supabase/migrations/20261222120000_notifiche_push.sql` dal SQL Editor.
3. Sempre dal SQL Editor, indirizzo e segreto per il cron (restano cifrati nel Vault, fuori dal codice):
   ```sql
   select vault.create_secret('https://<tuo-sito>.vercel.app/api/notifications/dispatch', 'notify_dispatch_url');
   select vault.create_secret('<CRON_SECRET>', 'notify_dispatch_secret');
   ```
4. Nell'app: «Notifiche» → **Attiva qui** → **Invia una prova**.

Su **iPhone/iPad** (iOS 16.4 o successivo) le notifiche arrivano solo all'app installata: Safari → Condividi →
«Aggiungi alla schermata Home», poi aprila da lì. In sviluppo (`npm run dev`) il service worker non c'è: per
provare in locale `npm run build && npm run preview`. Gli invii del cron si vedono in Supabase →
Integrations → Cron → `growth-planner-notifiche`.

### Archivio degli anni chiusi

Da Finanze → Gestione → Dati e backup si può chiudere un anno passato, dal più vecchio
(`src/modules/finance/domain/archive.ts`, `store/archiveStore.ts`). I suoi movimenti escono da
`operations` e finiscono in un'unica riga di `archives` (jsonb, che Postgres comprime da sé): l'app
carica e sincronizza solo gli anni aperti. I saldi restano esatti perché il saldo al 31/12 diventa il
saldo di apertura dei conti (con `openingDate` al 1° gennaio successivo); acquisti e vendite degli
investimenti e i movimenti di conti non configurati restano nel registro, così il portafoglio non
cambia. Gli anni chiusi si possono rivedere in sola lettura («Mostra anche gli anni chiusi») e
riaprire, partendo dall'ultimo. La vista `archives_overview` riporta lo spazio occupato prima e dopo
la compressione.

### Migrazione da Google Sheets a Supabase

Si procede un modulo alla volta. Quando un modulo passa al database, si elimina la sua parte sui
fogli Google.

1. ✅ Abitudini, Obiettivi, Agenda, Diario. Al primo avvio della nuova versione l'app copia nel
   database i dati della scheda nascosta `_planner_moduli` (letta una volta sola da
   `/api/planner/legacy`), più le modifiche locali mai arrivate al foglio. Le schede leggibili del
   foglio del planner (Scadenze, Obiettivi, Diario…) non vengono più aggiornate.
2. ✅ Finanze: conti, categorie, movimenti, valute, strumenti e piani di accumulo. Al primo avvio
   l'app unisce il foglio del bilancio, la configurazione della scheda nascosta `_planner`, il foglio
   degli strumenti (letti una volta sola da `/api/finance/legacy`) e il registro locale. Ogni movimento
   diventa una riga di `operations` con i nomi già canonici; la pagina «Importazione» non c'è più.
3. ✅ Buste paga: tabella `payslips`. Il salvataggio va prima nel database e, solo se il database ha
   confermato, su Drive (PDF nella cartella dell'anno e riga nel foglio `busta_paga_<anno>`, via
   `/api/finance/payroll`). `drive_synced_at` dice se la copia su Drive è aggiornata; la pagina elenca
   quelle da copiare. Doppioni e cedolino precedente si controllano nel database. Lo storico è stato
   importato dai fogli degli anni con stipendi tra i movimenti (`/api/finance/payroll-legacy`).

Le letture una tantum dei fogli (`/api/planner/legacy`, `/api/finance/legacy`, `/api/finance/payroll-legacy`
e i lettori in `server/` che usano) si potranno eliminare quando tutti i dispositivi avranno aperto la
nuova versione.

## Su mobile

Sotto i 640px la navigazione passa alla barra flottante in basso e le finestre diventano pannelli che
salgono dal basso (si chiudono anche trascinandoli giù dalla maniglia). Gli swipe orizzontali seguono
una sola regola, dall'elemento più interno a quello più esterno (`src/core/gestures/swipe.ts`):

| Dove si trascina | Verso sinistra | Verso destra |
|---|---|---|
| un task (`OccurrenceRow`) | come sul contenuto | segna fatto / di nuovo da fare |
| un calendario o un selettore «‹ periodo ›» | periodo successivo | periodo precedente |
| il resto del contenuto | pagina successiva | pagina precedente |

L'ordine delle pagine è quello dei menu: Home, poi le pagine di ogni modulo (campo `swipe` di
`AppModule`, vedi `src/app/shell/swipePages.ts`). Non partono swipe da campi di testo, grafici,
elementi con `data-no-swipe`, barre che scorrono in orizzontale né dai bordi dello schermo (lasciati
al gesto «indietro» del telefono).

## Aspetto e interazioni

- **Palette:** «Colori» nella barra laterale (su mobile: Altro → Colori dell'app). Giardino (standard),
  Mare, Confetto e Primavera; la scelta resta sul dispositivo (`gp.theme`). I colori sono solo token CSS:
  `src/core/styles/tokens.css` per la standard, `themes.css` per le altre (`<html data-theme="…">`);
  i nomi e le anteprime stanno in `src/core/theme/themes.ts`. Verde e rosso di saldi e avvisi restano
  uguali in ogni palette.
- **Caricamento:** schermata d'avvio in `index.html` (con i colori della palette scelta), barra in cima
  quando una pagina va ancora scaricata, scheletri al posto degli stati vuoti al primo accesso da un
  dispositivo, finché il database non risponde (`awaitingFirstLoad` in `tableSync.ts`).
- **Notifiche:** `toast()` (`src/core/ui/toast.ts`). Le eliminazioni di task, eventi, obiettivi, abitudini
  e voci di bilancio mostrano «Annulla»: le funzioni `remove` degli store restituiscono il ripristino.
- **Finestre con un modulo:** `UiDialog` con `guard` chiede conferma prima di chiudere (sfondo, Esc, X,
  trascinamento) se si è scritto qualcosa; i pulsanti della finestra chiudono senza chiedere.
  Ctrl+Invio o Ctrl+S (⌘ sul Mac) salvano il modulo della finestra.
- **Menu contestuali:** tasto destro, pressione prolungata con il dito o Maiusc+F10 su giorni del calendario,
  task ed eventi, eventi Google, impegni, movimenti, obiettivi e abitudini (Maiusc + tasto destro lascia il menu
  del browser). Un solo menu per l'app: `v-context-menu="() => voci"` da `src/core/ui/contextMenu.ts`,
  disegnato da `UiContextMenuHost`; con elementi annidati vince il più interno. Le voci dell'agenda sono in
  `modules/agenda/composables/useAgendaMenus.ts`.
- **Scorciatoie da tastiera:** «?» (o «Scorciatoie» nella barra laterale) apre l'elenco di quelle attive nella
  pagina. N aggiunge (l'azione del «+», con una lettera per ogni voce: N T nuovo task, N E evento…), G seguito da
  una lettera porta a una pagina (G C calendario, G F finanze…), ← → (o K J) cambiano giorno, mese o periodo,
  T torna a oggi, / cerca, Ctrl+S salva. Generali in `src/app/shell/globalShortcuts.ts`, quelle di pagina con
  `useShortcuts` / `usePeriodShortcuts` da `src/core/ui/shortcuts.ts`. Tacciono mentre si scrive e con una
  finestra aperta.
- **«Aggiungi» nell'agenda:** il pulsante dell'intestazione, il «+» della barra mobile e N creano task ed eventi nel
  giorno su cui è concentrata la vista (quello di «Oggi» o scelto nel calendario: `useAgendaFocusDay`).

## Aggiungere…

- **un endpoint:** il gestore in `server/<nome>.ts` (riceve `{ method, authorization, env, query, body }`
  e restituisce `{ status, body }`) e il file `api/<percorso>.ts` con `export default vercelHandler(gestore)`.
  In locale funziona subito, senza registrarlo da nessuna parte.
- **un modulo:** la cartella `src/modules/<nome>/` con un `AppModule` esportato da `index.ts`,
  registrato in `src/app/modules.ts`: barra laterale, barra mobile e route si generano da lì.
  Con il campo `swipe` le sue pagine si sfogliano con il dito.
- **uno swipe:** `useSwipe` (o `usePeriodSwipe` per cambiare periodo) da `src/core/gestures/swipe.ts`;
  la zona dichiara le direzioni che gestisce, le altre passano alla zona che la contiene.
- **un menu contestuale:** `v-context-menu="() => [{ label, icon, run, key? }, SEPARATOR, …]"` (importa
  `vContextMenu` da `src/core/ui/contextMenu.ts`); le voci si calcolano all'apertura, `cond && { … }` si salta.
- **una scorciatoia:** `useShortcuts([{ keys: ['x'], label, run }])` nella vista; per il periodo `usePeriodShortcuts`.
- **una palette:** un blocco `:root[data-theme='<id>']` in `themes.css` con gli stessi token degli
  altri, la voce in `THEMES` (`themes.ts`) e i suoi tre colori nella schermata d'avvio di `index.html`.
- **un menu di pagina:** `UiTabNav` (primo livello con icone, `variant="secondary"` per le pagine
  di una sezione). Per scegliere una vista dentro la pagina c'è `UiSegmented`.

## Pubblicazione

Vercel pubblica `main` (build `npm run build`, cartella `dist`). Le variabili d'ambiente sono le
stesse di `.env.example`; quelle con prefisso `VITE_` finiscono nel codice del browser, quindi solo
valori pubblici.
