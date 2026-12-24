import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Board } from '@/chess/Board';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { Spinner, useToast } from '@/ui/common';
import { Scene } from '@/ui/Sprite';
import { IconCheck, IconClose, IconFlag, IconLogin, IconNext, IconStar } from '@/ui/icons';
import { nextLevel } from '@shared/chesscom';
import { themeName, type AttemptMode, type Puzzle } from '@shared/puzzles';
import { fetchDaily, fetchMine, markSeen, pickPuzzle, puzzleById, saveAttempt, savedLevel, sessionLevel, setSessionLevel } from './data';
import { usePuzzle } from './usePuzzle';
import { MoveText } from '@/chess/MoveList';

const TITLES: Record<AttemptMode, string> = { puzzle: 'Puzzle', hard: 'Puzzle difficili', daily: 'Puzzle del giorno', review: 'Ripasso errori' };
const HARD_OFFSET = 300;

/** `blind`: puzzles where the opponent's moves are only written, see usePuzzle. */
export default function Training({ mode, blind = false }: { mode: AttemptMode; blind?: boolean }) {
  const title = blind ? 'Tattica alla cieca' : TITLES[mode];
  useDocumentTitle(`${title} · TaxChess`);
  const { profile, session, signIn, loading: authLoading } = useAuth();
  const toast = useToast();
  const [level, setLevel] = useState(() => sessionLevel(profile));
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [delta, setDelta] = useState<number | null>(null);
  const [daily, setDaily] = useState<{ streak: number; triedToday: boolean } | null>(null);
  const [queue, setQueue] = useState<Array<{ id: string; rating: number }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const levelRef = useRef(level);
  levelRef.current = level;
  const started = useRef(false);

  const next = useCallback(async (list = queue) => {
    setDelta(null);
    setError(null);
    try {
      if (mode === 'review') {
        if (!list) return;
        // Skips ids no longer in the puzzle files (after a rebuild).
        let rest = list;
        let found: Puzzle | null = null;
        while (!found && rest.length) {
          const [first, ...others] = rest;
          rest = others;
          found = await puzzleById(first.id, first.rating);
        }
        setQueue(rest);
        setPuzzle(found);
      } else {
        setPuzzle(await pickPuzzle(levelRef.current + (mode === 'hard' ? HARD_OFFSET : Math.round((Math.random() - 0.5) * 200))));
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Puzzle non disponibili, riprova.');
    }
  }, [mode, queue]);

  // Start at once: the level of this tab, else the Chess.com rating once the profile is known.
  useEffect(() => {
    if (started.current || mode === 'daily' || mode === 'review') return;
    if (authLoading && savedLevel() === null) return;
    started.current = true;
    const start = sessionLevel(profile);
    setLevel(start);
    levelRef.current = start;
    void next(null);
    // Runs once per page: `next` changes at every puzzle.
  }, [authLoading, profile, mode]);

  // The daily puzzle needs no account, so it does not wait for one.
  useEffect(() => {
    if (mode !== 'daily') return;
    let live = true;
    fetchDaily().then((today) => live && setPuzzle(today.puzzle))
      .catch((failure: unknown) => live && setError(failure instanceof Error ? failure.message : 'Errore, riprova.'));
    return () => { live = false; };
  }, [mode]);

  // Review is the one mode that needs the server: the player's missed puzzles.
  useEffect(() => {
    if (mode !== 'review' || authLoading || !profile) return;
    let live = true;
    fetchMine().then((mine) => live && void next(mine.stats.review))
      .catch((failure: unknown) => live && setError(failure instanceof Error ? failure.message : 'Errore, riprova.'));
    return () => { live = false; };
  }, [mode, authLoading, profile?.user_id]);

  // The daily streak, once the player is known; without it the daily puzzle still plays.
  useEffect(() => {
    if (mode !== 'daily' || !profile) return;
    let live = true;
    fetchMine().then((mine) => live && setDaily(mine.daily)).catch(() => undefined);
    return () => { live = false; };
  }, [mode, profile?.user_id]);

  const onFinish = useCallback((solved: boolean) => {
    if (!puzzle) return;
    markSeen(puzzle.id);
    if ((mode === 'puzzle' || mode === 'hard') && !blind) {
      const after = nextLevel(levelRef.current, puzzle.rating, solved);
      setDelta(after - levelRef.current);
      setLevel(after);
      levelRef.current = after;
      setSessionLevel(after);
    }
    if (!profile || blind) return;
    saveAttempt(puzzle, mode, solved, (message) => toast(message, 'error'));
    if (mode === 'daily' && solved) setDaily((current) => current && !current.triedToday ? { streak: current.streak + 1, triedToday: true } : current);
  }, [puzzle, profile, mode, blind, toast]);

  const game = usePuzzle(puzzle, onFinish, 450, blind, true);

  if (mode === 'review' && !authLoading && !session) return <LoginNeeded onSignIn={signIn} />;
  if (error) {
    return <div className="page empty"><Scene name="lost" /><h1 className="page-title">Qualcosa non va</h1><p>{error}</p><button type="button" className="btn btn-primary" onClick={() => location.reload()}>Riprova</button></div>;
  }
  if (mode === 'review' && queue && !puzzle) {
    return <div className="page empty"><Scene name="win" /><h1 className="page-title">Niente da ripassare</h1><p>Non hai puzzle sbagliati da rifare. Ottimo lavoro.</p><Link className="btn btn-primary" to="/minigiochi/puzzle">Gioca un puzzle</Link></div>;
  }

  const finished = game.status === 'solved' || game.status === 'failed';
  const side = game.playerColor === 'white' ? 'il Bianco' : 'il Nero';
  return (
    <div className="table puzzle">
      <section className="board-col" aria-label="Scacchiera">
        <Board chess={game.chess} orientation={game.playerColor} lastMove={game.lastMove} dests={game.dests} playerColor={game.playerColor}
          settings={game.settings} onMove={game.onMove} marks={game.marks} />
      </section>
      <aside className="side">
        <div className="side-head puzzle-head">
          <h1>{title}</h1>
          {(mode === 'puzzle' || mode === 'hard') && (
            <span className="tnum puzzle-rating" title="Il livello parte dal tuo Elo rapid di Chess.com e segue i puzzle di oggi">Livello {level}
              {delta !== null && <b className={delta >= 0 ? 'delta-up' : 'delta-down'}>{delta >= 0 ? `+${delta}` : delta}</b>}
            </span>
          )}
        </div>
        <div className="side-body puzzle-body" aria-live="polite">
          {!puzzle || game.status === 'loading' ? <Spinner /> : game.status === 'playing' ? (
            game.missed
              ? <div className="puzzle-state bad"><IconClose size={28} />Non era quella. Riprova, oppure arrenditi per vedere la soluzione</div>
              : <div className="puzzle-state"><span className={`turn-dot ${game.playerColor}`} />Muove {side}: trova la mossa migliore</div>
          ) : game.status === 'solved' ? (
            <div className="puzzle-state good"><IconCheck size={28} />{game.missed ? 'Risolto, al secondo tentativo' : 'Risolto!'}</div>
          ) : (
            <div className="puzzle-state bad"><IconFlag size={28} />Ecco la soluzione: le frecce verdi mostrano le mosse</div>
          )}
          {finished && puzzle && (
            <dl className="puzzle-facts">
              <div><dt>Rating del puzzle</dt><dd className="tnum">{puzzle.rating}</dd></div>
              {puzzle.themes.length > 0 && <div><dt>Temi</dt><dd>{puzzle.themes.slice(0, 4).map(themeName).join(', ')}</dd></div>}
            </dl>
          )}
          {blind && game.heard.length > 0 && (
            <p className="guess-text blind-move">{game.status === 'playing' ? 'L\'avversario ha giocato' : 'L\'avversario aveva giocato'} <b><MoveText san={game.heard[game.heard.length - 1]} /></b>{game.status === 'playing' && ': la scacchiera non lo mostra'}</p>
          )}
          {mode === 'daily' && daily && (
            <p className="puzzle-note"><IconStar size={18} />Serie giornaliera: <b className="tnum">{daily.streak}</b> {daily.streak === 1 ? 'giorno' : 'giorni'}</p>
          )}
          {mode === 'review' && queue && <p className="puzzle-note muted">Ancora da ripassare: <b className="tnum">{queue.length}</b></p>}
        </div>
        <div className="side-foot">
          {!session && !authLoading && !blind && (
            <button type="button" className="btn btn-block" onClick={() => void signIn()}><IconLogin size={20} />Accedi per salvare i progressi</button>
          )}
          {game.status === 'playing' && (
            <button type="button" className="btn btn-block" onClick={game.giveUp}><IconFlag size={20} />Arrenditi e mostra la soluzione</button>
          )}
          {mode === 'daily' ? (
            <Link className={`btn btn-lg btn-block${finished ? ' btn-primary' : ''}`} to="/minigiochi/puzzle">Altri puzzle<IconNext size={22} /></Link>
          ) : (
            <button type="button" className={`btn btn-lg btn-block${finished ? ' btn-primary' : ''}`} onClick={() => void next()} disabled={!puzzle && mode !== 'review'}>
              {finished ? 'Prossimo puzzle' : 'Salta'}<IconNext size={22} />
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

export function LoginNeeded({ onSignIn }: { onSignIn: () => Promise<void> }) {
  return (
    <div className="page empty">
      <Scene name="gate" />
      <h1 className="page-title">Serve l'accesso</h1>
      <p>Accedi con Discord per salvare i puzzle che giochi e ritrovarli qui.</p>
      <button type="button" className="btn btn-primary" onClick={() => void onSignIn()}><IconLogin size={20} />Accedi</button>
    </div>
  );
}
