# Sezioni nuove: decisioni e ordine

Deciso con Tasso il 24/12/2026. Tutto usa lo stile grafico attuale del sito (token e componenti in `src/styles.css` e `src/ui/`), niente colori o font nuovi.

## Sezioni
- **Minigiochi** (`/minigiochi`): griglia di bottoni, uno per gioco.
  - Puzzle: classici con rating, del giorno, difficili, Streak, Storm, Racer, ripasso sbagliati, statistiche (dashboard), classifiche legate all'account TaxChess.
  - Indovina: Elo, la mossa (e le mosse dopo), la valutazione, l'apertura, Chessle, tattica alla cieca (scacchiera di 2 mosse prima).
- **Biblioteca**: esploratore delle aperture unito ai libri interattivi (aperture e tecniche di nicchia). Testi: bozze generate a partire dai nomi delle aperture già nel sito (sono liberi da diritti), controllate da Tasso.
- **Chess DNA** (review dell'account): analizza le partite di un account **Chess.com** (non quelle di TaxChess) con un bottone. Dentro: report sul profilo, albero delle aperture, puzzle presi dai propri errori, calcolatore Elo.
- **Pezzi invisibili** in partita: bottone nella colonna laterale, nasconde i pezzi solo a chi lo preme e non si può spegnere per 3 mosse.

## Scartato o rimandato
- Coach AI in chat: rimandato a dopo DNA e puzzle (costa a ogni messaggio).
- Crea il tuo puzzle, varianti, tornei, lezioni base: scartati per ora.

## Ordine delle PR
1. Minigiochi + puzzle (tutto tranne Racer)
2. Minigiochi "indovina"
3. Pezzi invisibili
4. Biblioteca
5. Chess DNA
6. Puzzle Racer, poi forse Coach AI

## Vincoli
- Il database Supabase è lo stesso di TaxCloud: i puzzle (database Lichess, CC0) stanno in file statici divisi per difficoltà; nel database ci sono solo i risultati.
- Esploratore aperture: prima di costruire, verificare se l'API pubblica di Lichess chiede il login.
- Chess DNA: Stockfish gira nel browser, quindi va limitato alle ultime N partite e serve una barra di avanzamento.
