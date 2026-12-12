# Growth Planner

App personale per finanze, agenda, abitudini, obiettivi e diario. È una single-page app Vue 3,
installabile su telefono e computer (PWA), pubblicata su Vercel con il piano gratuito.

## Come è fatta

```
browser (Vue 3 + Pinia, PWA)
  │
  ├── /api/*  → funzioni Vercel in api/      → gestori in server/
  │                                             ├── Google Sheets e Drive (ponte Apps Script)
  │                                             └── login: token dell'app → sessione Supabase
  │
  └── Supabase (Postgres, Row Level Security)   ← migrazione in corso, vedi sotto
```

| Cartella | Contenuto |
|---|---|
| `src/app/` | struttura dell'app: router, login, navigazione (`shell/`), sincronizzazione del planner |
| `src/core/` | componenti UI (`ui/`), stili e token di design, utilità, client del database (`db/`) |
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
| `npm run google:auth` | ottiene il refresh token OAuth per Google Drive |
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

### Migrazione da Google Sheets a Supabase

Si procede un modulo alla volta. Quando un modulo passa al database, si elimina la sua parte sui
fogli Google.

1. Abitudini, Obiettivi, Agenda, Diario (oggi nella scheda nascosta `_planner_moduli`)
2. Finanze: conti, categorie, operazioni, investimenti; poi via la pagina «Importazione»
3. Buste paga: salvate prima nel database e poi copiate su Drive (PDF e foglio `busta_paga_<anno>`)

## Aggiungere…

- **un endpoint:** il gestore in `server/<nome>.ts` (riceve `{ method, authorization, env, query, body }`
  e restituisce `{ status, body }`) e il file `api/<percorso>.ts` con `export default vercelHandler(gestore)`.
  In locale funziona subito, senza registrarlo da nessuna parte.
- **un modulo:** la cartella `src/modules/<nome>/` con un `AppModule` esportato da `index.ts`,
  registrato in `src/app/modules.ts`: barra laterale, barra mobile e route si generano da lì.
- **un menu di pagina:** `UiTabNav` (primo livello con icone, `variant="secondary"` per le pagine
  di una sezione). Per scegliere una vista dentro la pagina c'è `UiSegmented`.

## Pubblicazione

Vercel pubblica `main` (build `npm run build`, cartella `dist`). Le variabili d'ambiente sono le
stesse di `.env.example`; quelle con prefisso `VITE_` finiscono nel codice del browser, quindi solo
valori pubblici.
