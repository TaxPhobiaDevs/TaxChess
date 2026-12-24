# TaxChess

Scacchi online per la community TaxPhobia: partite con orologio, link condivisibili, spettatori, cronologia e analisi Stockfish nel browser.

Licenza: GPL-3.0-or-later (vedi `LICENSE`). Il sorgente è pubblico perché usa componenti GPL: Chessground (scacchiera), Stockfish (motore) e alcuni set di pezzi. Le licenze dei pezzi sono in `public/pieces/LICENSES.md`.

## Stack

React 19, TypeScript, Vite, Vercel Functions, Supabase (stesso progetto di TaxCloud), `chess.js` per le regole, `@lichess-org/chessground` per la scacchiera, `@solar-icons/react` per le icone, `stockfish` 19 (WASM single-thread) per l'analisi.

## Come funziona

- **Login:** Discord OAuth tramite Supabase (PKCE). Gli utenti sono quelli di `auth.users`, gli stessi di TaxCloud. Il profilo scacchi vive in `chess_profiles`.
- **Arbitro:** il server (`api/`) valida ogni mossa con `chess.js`, tiene l'orologio con l'ora del server e decide matto, patta, tempo scaduto e abbandono. I client non scrivono mai sulle partite.
- **Tempo reale:** i client ascoltano la riga della partita con Supabase Realtime (con un polling leggero come rete di sicurezza). La mossa appare subito sulla propria scacchiera e viene poi confermata dal server.
- **Orologio:** parte dopo la seconda mossa. Prima, 60 secondi per muovere poi la partita viene annullata. La caduta della bandierina la dichiara il server su richiesta di chiunque guardi.
- **Link e spettatori:** `/game/<id>` è il link unico. Chi è uno dei due giocatori gioca, chiunque altro guarda in sola lettura.
- **Sfide:** ricerca rapida per ritmo, oppure sfida privata con link (`/c/<id>`). Classificate (Glicko-2 separato per Bullet, Blitz, Rapid, Classica) o amichevoli.
- **Scacchiera:** `patches/` modifica chessground (con patch-package, applicata da `npm install`) perché i pezzi siano posizionati in proporzione alla scacchiera e non in pixel. Va rigenerata quando si aggiorna chessground.
- **Revisione condivisa:** la prima analisi di una partita viene salvata in `chess_analyses` e la vedono tutti. Il server tiene solo la più precisa (`analysisStrength` in `shared/analysis.ts`: profondità, più 4 per il motore Full); quella fatta con le proprie impostazioni resta nel browser. Le aperture vengono da lichess-org/chess-openings (CC0), rigenerabili con `scripts/build-openings.mjs`.
- **Analisi in parallelo:** più motori a thread singolo si dividono le posizioni della partita (`src/chess/analyse-positions.ts`). Quanti usarne si sceglie nelle impostazioni e vale solo per quel dispositivo.
- **Analisi:** Stockfish gira nel browser. Il Lite (1,8 MB) è incluso nel sito e si salva in Cache Storage alla prima analisi; il Full (95 MB) si scarica dalle impostazioni da unpkg e resta nel browser.
- **Game Review:** `/review` apre la revisione di una partita da PGN, da un link Chess.com o Lichess, o dalla lista di un account collegato per nome utente. L'API pubblica di Chess.com trova una partita solo nell'archivio mensile di un giocatore: si usa il `?username=` del link, se c'è, altrimenti l'account collegato o il nome che si scrive; i mesi si scorrono a dimezzamento sugli id delle partite live. Le API pubbliche di Chess.com e Lichess si chiamano dal browser; partite importate e account collegati restano in localStorage, l'analisi in Cache Storage come le altre.
- **Minigiochi:** `/minigiochi` raccoglie i puzzle: con rating (Glicko-2 a parte, chiave `puzzle` di `chess_profiles.ratings`), del giorno, difficili, Storm, Streak, ripasso degli errori, statistiche e classifiche. I puzzle sono ~37.500 dal database di Lichess (CC0), divisi per fasce di 100 punti in `public/puzzles/`; il browser scarica solo la fascia che serve. Il server registra i tentativi in `chess_puzzle_attempts` (solo il primo tentativo su un puzzle conta per il rating) e i punteggi in `chess_puzzle_runs`. Per rigenerarli: scarica `lichess_db_puzzle.csv.zst` da database.lichess.org e lancia `node scripts/build-puzzles.mjs <file>`. Nella sezione **Indovina** ci sono: Elo, la mossa, l'apertura, la valutazione, Chessle e la tattica alla cieca. I dati stanno in `public/minigames/`: partite e posizioni vengono da un mese di partite Lichess (CC0) analizzate dal motore; i nomi delle aperture da `src/chess/openings.json`. Per rigenerarli: `node scripts/build-minigames.mjs [file.pgn.zst]` (senza file rifà solo le aperture).

## Configurazione

1. Applica in ordine i file di `supabase/migrations/` al progetto Supabase (solo tabelle `chess_*`, nessuna tabella di TaxCloud viene toccata).
2. In Supabase, Authentication, URL Configuration: aggiungi l'URL del sito (e `http://localhost:5174`) a Site URL / Redirect URLs. Il provider Discord è già attivo per TaxCloud.
3. In Realtime, controlla che `chess_games` e `chess_seeks` siano nella publication `supabase_realtime` (la migration li aggiunge).
4. Variabili (vedi `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (pubbliche, chiave `sb_publishable_...`) e `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (chiave `sb_secret_...`, solo server, su Vercel).

## Sviluppo

```sh
npm ci
npm run dev      # http://localhost:5174, serve vercel dev per le API
npm test         # orologio, Glicko-2, regole, revisione
npm run build
```

Le API sono Vercel Functions: per provarle in locale usa `vercel dev`.
