import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { legalDests } from '@shared/game-rules';
import { Link, useParams } from 'react-router';
import type { EngineSetup, SearchResult } from '@shared/analysis';
import type { Color } from '@shared/clock';
import { Board } from '@/chess/Board';
import type { Mark } from '@/chess/BoardMarks';
import { ClassIcon } from '@/chess/ClassIcon';
import { ENGINES } from '@/chess/engine';
import { EvalGraph } from '@/chess/EvalGraph';
import { MoveList, MoveText } from '@/chess/MoveList';
import { buildPositions } from '@/chess/positions';
import { CLASS_LABEL, CLASS_ORDER, CLASS_SENTENCE, formatScore, reviewGame, winPercent, type MoveClass, type OpeningBook, type Review } from '@/chess/review';
import { useAnalysis, type ReviewGame } from '@/chess/useAnalysis';
import { useMoveSound } from '@/chess/useMoveSound';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { useSettings } from '@/lib/settings';
import { reviewGameClassic } from '@/chess/review-classic';
import { LIVE_LINES, useLiveEngine } from '@/chess/useLiveEngine';
import { Avatar, Dialog, Spinner } from '@/ui/common';
import { Scene } from '@/ui/Sprite';
import { IconFirst, IconFlip, IconLast, IconNext, IconPause, IconPlay, IconPrev, IconRefresh, IconRestart, IconStar, IconSuspicious } from '@/ui/icons';

const NO_RESULTS: Array<SearchResult | undefined> = [];
const AUTOPLAY_MS = 1100;
/** Moves for which pointing at something better makes sense. */
const IMPROVABLE: MoveClass[] = ['good', 'inaccuracy', 'mistake', 'miss', 'blunder'];

/** The opening book is loaded only here: it is bigger than the rest of the page. */
function useOpeningBook(): OpeningBook | null {
  const [book, setBook] = useState<OpeningBook | null>(null);
  useEffect(() => {
    let cancelled = false;
    import('@/chess/openings.json')
      .then((module) => { if (!cancelled) setBook(module.default); })
      // Without the book the review still works, only without book moves.
      .catch((error: unknown) => { console.error(error); if (!cancelled) setBook({}); });
    return () => { cancelled = true; };
  }, []);
  return book;
}

function sanOf(fen: string, uci: string): string {
  return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
}

function sanLine(fen: string, pv: string[]): string {
  const chess = new Chess(fen);
  return pv.map((uci) => chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san).join(' ');
}

/** The viewer's own moves, starting from a position of the game. */
interface Branch {
  /** The whole move list: the game up to `base`, then the new moves. */
  uci: string[];
  base: number;
  /** Position of the game to show again on "Riprendi". */
  returnTo: number;
}

const describe = ({ engine, depth }: EngineSetup) => `${ENGINES[engine].label}, profondità ${depth}`;

/** The review of a TaxChess game, or with `imported` of a game imported in Game Review. */
export default function Analysis({ imported = false }: { imported?: boolean }) {
  const { id = '' } = useParams();
  const { settings } = useSettings();
  const { session } = useAuth();
  useDocumentTitle(imported ? 'Game Review · TaxChess' : 'Analisi · TaxChess');
  const { game, state, supported, run, error, shared, own, source, setSource, shown, analyse, stop, canImprove } = useAnalysis(id, imported);
  const book = useOpeningBook();
  const [view, setView] = useState<'summary' | 'moves'>('summary');
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [playing, setPlaying] = useState(false);

  const [branch, setBranch] = useState<Branch | null>(null);

  const uci = branch?.uci ?? game?.uci;
  const positions = useMemo(() => (uci ? buildPositions(uci) : []), [uci]);
  const last = Math.max(0, positions.length - 1);
  useMoveSound(positions, index);
  const judge = useMemo(() => {
    if (!game || !book) return null;
    const ratings = { white: game.white_rating, black: game.black_rating };
    return (moves: string[], results: SearchResult[]) => (settings.reviewModel === 'classic'
      ? reviewGameClassic(moves, results, book) : reviewGame(moves, results, book, ratings));
  }, [game, book, settings.reviewModel]);
  const review = useMemo(() => (game && shown && judge ? judge(game.uci, shown.results) : null), [game, shown, judge]);

  const onBranch = branch !== null && index > branch.base;
  const live = useLiveEngine(onBranch ? positions[index]?.fen ?? null : null, settings.engine, settings.analysisDepth);
  const branchResults = useMemo(() => (branch
    ? positions.map(({ fen }, i): SearchResult | undefined => (i <= branch.base ? shown?.results[i] : live.results[fen])) : null), [branch, positions, shown, live.results]);
  const branchReview = useMemo(() => {
    if (!branch || !branchResults || !judge) return undefined;
    // A move can be judged only once the positions before and after it are evaluated.
    const { classes, opening } = judge(branch.uci, branchResults.map((result) => result ?? { best: null, lines: [] }));
    return { opening, classes: classes.map((value, i) => (branchResults[i] && branchResults[i + 1] ? value : undefined)) };
  }, [branch, branchResults, judge]);

  const fenHere = positions[index]?.fen;
  const dests = useMemo(() => (fenHere ? legalDests(new Chess(fenHere)) : null), [fenHere]);

  useEffect(() => { setView('summary'); setIndex(0); setPlaying(false); setFlipped(false); setBranch(null); }, [id]);

  const go = (next: number) => { setPlaying(false); setIndex(Math.min(last, Math.max(0, next))); };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, [role="dialog"]')) return;
      const targets: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, ArrowUp: 0, Home: 0, ArrowDown: last, End: last };
      const next = targets[event.key];
      if (next === undefined) return;
      event.preventDefault();
      setPlaying(false);
      setIndex(Math.min(last, Math.max(0, next)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, last]);

  useEffect(() => {
    if (!playing) return;
    if (index >= last) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setIndex(index + 1), AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [playing, index, last]);

  if (state === 'loading') return <div className="page empty"><Spinner /></div>;
  if (state === 'error') return <div className="page empty"><Scene name="loss" /><p>Non riesco a caricare la partita. Controlla la connessione.</p><button type="button" className="btn" onClick={() => window.location.reload()}>Riprova</button></div>;
  if (state === 'missing' || !game) return (
    <div className="page empty"><Scene name="lost" /><h1 className="page-title">Partita non trovata</h1>
      {imported && <p>Le partite importate restano solo in questo browser: importala di nuovo.</p>}
      {imported ? <Link className="btn btn-primary" to="/review">Torna a Game Review</Link> : <Link className="btn" to="/">Torna alla lobby</Link>}</div>
  );
  if (game.status === 'active') return <div className="page empty"><Scene name="versus" /><h1 className="page-title">Partita in corso</h1><p>L'analisi è disponibile a partita finita.</p><Link className="btn btn-primary" to={`/game/${game.id}`}>Vai alla partita</Link></div>;
  if (!supported && !shown) return <div className="page empty"><Scene name="lost" /><h1 className="page-title">Browser non supportato</h1><p>Nessuno ha ancora analizzato questa partita e questo browser non può farlo: servono WebAssembly e Cache Storage.</p></div>;

  // A first analysis fills the page while it runs; a repeated one leaves the current one on screen until it is done.
  const gameResults = shown?.results ?? (run?.step === 'analysing' ? run.results : NO_RESULTS);
  const analysed = run?.step === 'analysing' ? run.results.filter(Boolean).length : 0;
  const results = branchResults ?? gameResults;
  const { classes, opening } = (branch ? branchReview : review) ?? {};
  const line = results[index]?.lines[0];
  const winWhite = line ? winPercent(line.score) : 50;
  const iAmBlack = game.viewerColor ? game.viewerColor === 'black' : session?.user.id === game.black_id;
  const orientation: Color = iAmBlack !== flipped ? 'black' : 'white';
  const position = positions[index];
  const chessHere = new Chess(position.fen);
  const value = index > 0 ? classes?.[index - 1] : undefined;
  const bestBefore = index > 0 ? results[index - 1]?.best ?? null : null;
  const missedBest = bestBefore && bestBefore !== position.move?.uci ? bestBefore : null;
  const better = value && IMPROVABLE.includes(value) ? missedBest : null;
  // On the viewer's own moves the arrow points at what to play next, in the game at what was missed.
  const next = results[index]?.best;
  const marks: Mark[] = onBranch ? (next ? [{ orig: next.slice(0, 2), dest: next.slice(2, 4), color: 'best' }] : []) : better ? [{ orig: better.slice(0, 2), dest: better.slice(2, 4), color: 'best' }] : [];
  const turn: Color = chessHere.turn() === 'w' ? 'white' : 'black';

  /** Plays `move` from the position after ply `from`, leaving the game if it differs. */
  const playFrom = (from: number, move: string, returnTo: number) => {
    const current = branch?.uci ?? game.uci;
    setPlaying(false);
    setView('moves');
    setIndex(from + 1);
    if (current[from] === move) return;
    setBranch({ uci: [...current.slice(0, from), move], base: Math.min(branch?.base ?? from, from), returnTo: branch?.returnTo ?? returnTo });
  };
  const onMove = (from: string, to: string, promotion?: string) => {
    playFrom(index, `${from}${to}${promotion ?? ''}`, index);
  };
  const resume = () => {
    if (!branch) return;
    setIndex(branch.returnTo);
    setBranch(null);
  };
  const top: Color = orientation === 'white' ? 'black' : 'white';

  const name = (color: Color) => (
    <div className="strip"><Avatar url={game[color].avatar_url} name={game[color].username} size={40} /><div className="strip-info"><div className="strip-name"><span>{game[color].username}</span><span className="muted tnum">{game[`${color}_rating`]}</span></div></div></div>
  );

  return (
    <div className="table analysis">
      <div className="evalbar" aria-label={line ? `Valutazione ${formatScore(line.score)}` : 'Valutazione in corso'} role="img">
        <div className="evalbar-fill" style={{ height: `${orientation === 'white' ? 100 - winWhite : winWhite}%`, [orientation === 'white' ? 'top' : 'bottom']: 0 }} />
        {line && <span className="evalbar-label" style={{ [orientation === 'white' ? 'bottom' : 'top']: 0 }}>{formatScore(line.score)}</span>}
      </div>

      <section className="board-col" aria-label="Scacchiera">
        {name(top)}
        <Board
          fen={position.fen} orientation={orientation} lastMove={position.move ? [position.move.from, position.move.to] : null}
          check={chessHere.inCheck()} dests={dests} playerColor={turn} turn={turn}
          settings={settings} onMove={onMove} marks={marks} badge={value && position.move ? { square: position.move.to, value } : null}
        />
        {name(orientation)}
      </section>

      <aside className="side">
        <div className="side-head review-head">
          <div className="review-title">
            {view === 'moves' && <button type="button" className="btn btn-icon" onClick={() => { resume(); setView('summary'); }} aria-label="Torna al riepilogo"><IconPrev size={20} /></button>}
            <h1>Revisione partita</h1>
            {!imported && (
              <div className="seg" role="radiogroup" aria-label="Quale analisi vedere">
                <button type="button" role="radio" aria-checked={Boolean(shared) && source === 'shared'} disabled={!shared} title="La più precisa fatta finora da chiunque" onClick={() => setSource('shared')}>Migliore</button>
                <button type="button" role="radio" aria-checked={Boolean(own) && source === 'own'} disabled={!own} title="Quella fatta con le tue impostazioni" onClick={() => setSource('own')}>Mia</button>
              </div>
            )}
          </div>
          <div className="engine-state" role="status">
            {run?.step === 'installing' ? <Progress label="Scarico il motore (una volta sola)…" done={run.progress} of={1} />
              : run ? <Progress label={`Analizzo la partita… ${analysed}/${game.uci.length + 1}`} done={analysed} of={game.uci.length + 1} />
                : error ? <span className="delta-down">{error}</span>
                  : shown && <span className="muted">{describe(shown)}{source === 'shared' && shared ? `, di ${shared.profile?.username ?? 'un giocatore'}` : ', solo in questo browser'}</span>}
          </div>
        </div>

        {view === 'summary' ? (
          <>
            <div className="side-body summary">
              <EvalGraph results={gameResults} total={game.uci.length + 1} index={index} classes={review?.classes} onSelect={go} />
              <Summary game={game} review={review} />
            </div>
            <div className="side-foot">
              {run
                ? <button type="button" className="btn" onClick={stop}>Interrompi</button>
                : <button type="button" className="btn" disabled={!supported} onClick={analyse}><IconRefresh size={18} />{!shown ? 'Analizza' : canImprove ? 'Rianalizza, più preciso' : 'Rianalizza con le mie impostazioni'}</button>}
              <button type="button" className="btn btn-primary btn-lg" disabled={!review} onClick={() => { setView('moves'); go(Math.max(index, 1)); }}>Inizia revisione</button>
            </div>
          </>
        ) : (
          <>
            <div className="coach">
              <img src="/sprites/character_yellow_front.svg" alt="" width="72" height="72" />
              <div className="bubble" aria-live="polite">
                {value && position.move ? (
                  <>
                    <p><ClassIcon value={value} /><span><MoveText san={position.move.san} /> {CLASS_SENTENCE[value]}</span></p>
                    <small>{better ? <>Meglio <MoveText san={sanOf(positions[index - 1].fen, better)} /></> : value === 'book' ? opening : null}</small>
                  </>
                ) : position.move ? <><p><MoveText san={position.move.san} /></p><small>{live.error ?? 'Valuto la mossa…'}</small></> : <p>Posizione iniziale</p>}
                {line && <b className="tnum">{formatScore(line.score)}</b>}
              </div>
            </div>
            <div className="review-next">
              <button type="button" className="btn" disabled={!missedBest} onClick={() => { if (missedBest) playFrom(index - 1, missedBest, index); }}><IconStar size={18} />Mostra la migliore</button>
              {branch
                ? <button type="button" className="btn btn-primary" onClick={resume}><IconRestart size={18} />Riprendi</button>
                : <button type="button" className="btn btn-primary" disabled={index >= last} onClick={() => go(index + 1)}><IconNext size={20} />Avanti</button>}
            </div>
            <MoveList san={branch ? positions.slice(1).map(({ move }) => move!.san) : game.san} current={index} onSelect={go} classes={classes} branchAt={branch?.base} />
            {branch
              ? <LiveLines fen={position.fen} result={results[index]} onPlay={(move) => playFrom(index, move, index)} />
              : <EvalGraph results={gameResults} total={positions.length} index={index} classes={review?.classes} onSelect={go} />}
            <div className="side-foot">
              <div className="controls review-controls">
                <button type="button" className="btn btn-icon" onClick={() => go(0)} disabled={index === 0} aria-label="Inizio"><IconFirst size={20} /></button>
                <button type="button" className="btn btn-icon" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Indietro"><IconPrev size={20} /></button>
                <button type="button" className="btn btn-icon" onClick={() => { if (index >= last) setIndex(0); setPlaying(!playing); }} aria-label={playing ? 'Pausa' : 'Riproduci'}>{playing ? <IconPause size={20} /> : <IconPlay size={20} />}</button>
                <button type="button" className="btn btn-icon" onClick={() => go(index + 1)} disabled={index >= last} aria-label="Avanti di una mossa"><IconNext size={20} /></button>
                <button type="button" className="btn btn-icon" onClick={() => go(last)} disabled={index >= last} aria-label="Fine"><IconLast size={20} /></button>
                <button type="button" className="btn btn-icon" onClick={() => setFlipped(!flipped)} aria-label="Ruota la scacchiera"><IconFlip size={20} /></button>
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/** The engine's best continuations from the shown position; clicking one plays its first move. */
function LiveLines({ fen, result, onPlay }: { fen: string; result: SearchResult | undefined; onPlay: (uci: string) => void }) {
  const rows = (result?.lines ?? []).slice(0, LIVE_LINES).filter((line) => line.pv.length);
  const over = result && !rows.length;
  return (
    <div className="live-lines" aria-label="Linee del motore">
      {rows.map((line) => (
        <button key={line.multipv} type="button" className="live-line" onClick={() => onPlay(line.pv[0])}>
          <b className="tnum">{formatScore(line.score)}</b><span>{sanLine(fen, line.pv)}</span>
        </button>
      ))}
      {!rows.length && <p className="muted">{over ? 'Partita finita in questa posizione.' : 'Il motore sta pensando…'}</p>}
    </div>
  );
}

function Progress({ label, done, of }: { label: string; done: number; of: number }) {
  return (
    <>
      <span>{label}</span>
      <div className="progress" role="progressbar" aria-label={label} aria-valuenow={Math.round((done / of) * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${(done / of) * 100}%` }} /></div>
    </>
  );
}

function Summary({ game, review }: { game: ReviewGame; review: Review | null }) {
  const [explained, setExplained] = useState<Color | null>(null);
  const accuracy = (color: Color) => (
    <span className="accuracy">
      <b className={`acc tnum ${color}`}>{review ? review.accuracy[color].toFixed(1) : '…'}</b>
      {review?.suspicious[color] && <button type="button" className="suspicious" onClick={() => setExplained(color)} aria-label={`Precisione insolita di ${game[color].username}`}><IconSuspicious size={22} /></button>}
    </span>
  );
  return (
    <>
      <div className="review-line players"><span>Giocatori</span>{(['white', 'black'] as const).map((color) => <div key={color}><Avatar url={game[color].avatar_url} name={game[color].username} size={38} /><small>{game[color].username}</small></div>)}</div>
      <div className="review-line"><span>Precisione</span>{accuracy('white')}{accuracy('black')}</div>
      <div className="review-classes">
        {CLASS_ORDER.filter((value) => value !== 'forced').map((value) => (
          <div key={value} className={`review-line cls-${value}`}>
            <span>{CLASS_LABEL[value]}</span>
            <b className="tnum">{review ? review.counts.white[value] : '…'}</b>
            <ClassIcon value={value} />
            <b className="tnum">{review ? review.counts.black[value] : '…'}</b>
          </div>
        ))}
      </div>
      <div className="review-opening"><span>Apertura</span><strong>{review ? review.opening ?? 'Fuori dal libro' : '…'}</strong></div>
      {explained && (
        <Dialog title="Precisione insolita" onClose={() => setExplained(null)}>
          <p className="muted">{game[explained].username} ha giocato molto vicino al motore: {review?.accuracy[explained].toFixed(1)} di precisione. È un segnale, non una prova: in partite facili o molto teoriche può succedere a chiunque.</p>
          <div className="dialog-actions"><button type="button" className="btn btn-primary" onClick={() => setExplained(null)}>Ho capito</button></div>
        </Dialog>
      )}
    </>
  );
}
