import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Link, useNavigate, useParams } from 'react-router';
import { CLOCK_START_PLY, fallenFlag, firstMoveExpired, remainingMs, type Color } from '@shared/clock';
import { legalDests } from '@shared/game-rules';
import { CATEGORY_LABEL, formatControl } from '@shared/time-controls';
import type { GameWithPlayers } from '@shared/types';
import { Board } from '@/chess/Board';
import { EndCard } from '@/chess/EndCard';
import { MoveList } from '@/chess/MoveList';
import { PlayerStrip } from '@/chess/PlayerStrip';
import { buildPositions, capturedPieces } from '@/chess/positions';
import { useMoveSound } from '@/chess/useMoveSound';
import { useGame } from '@/chess/useGame';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle, useTick } from '@/lib/hooks';
import { serverNow } from '@/lib/server-time';
import { useSettings } from '@/lib/settings';
import { play } from '@/lib/sound';
import { Dialog, Spinner, useToast } from '@/ui/common';
import { IconBrain, IconEye, IconFirst, IconFlag, IconFlip, IconLast, IconLogin, IconNext, IconPrev, IconShare } from '@/ui/icons';
import { Scene } from '@/ui/Sprite';
import { CategoryIcon } from '@/ui/CategoryIcon';

export default function GamePage() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  // The session is enough to know who is playing: waiting for the profile would leave the board locked if that request fails.
  const myId = session?.user.id ?? null;
  const { game, state, connected, error, move, act, clearError } = useGame(id, myId);
  useDocumentTitle('Partita · TaxChess');

  if (state === 'loading') return <div className="page empty"><Spinner /></div>;
  if (state === 'missing') return (
    <div className="page empty"><Scene name="lost" /><h1 className="page-title">Partita non trovata</h1><p>Il link potrebbe essere sbagliato.</p><Link className="btn btn-primary" to="/">Torna alla lobby</Link></div>
  );
  if (state === 'error' || !game) return <div className="page empty"><Scene name="loss" /><p>Non riesco a caricare la partita. Controlla la connessione.</p><button type="button" className="btn" onClick={() => window.location.reload()}>Riprova</button></div>;
  return <GameView game={game} myId={myId} connected={connected} error={error} clearError={clearError} move={move} act={act} />;
}

interface ViewProps {
  game: GameWithPlayers;
  myId: string | null;
  connected: boolean;
  error: string | null;
  clearError: () => void;
  move: (from: string, to: string, promotion?: string) => Promise<void>;
  act: (action: string, body?: unknown) => Promise<void>;
}

function GameView({ game, myId, connected, error, clearError, move, act }: ViewProps) {
  const { settings } = useSettings();
  const { signIn } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [flipped, setFlipped] = useState(false);
  const [viewPly, setViewPly] = useState<number | null>(null);
  const [dismissedEnd, setDismissedEnd] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [busy, setBusy] = useState(false);

  const active = game.status === 'active';
  const myColor: Color | null = myId === game.white_id ? 'white' : myId === game.black_id ? 'black' : null;
  const turn: Color = game.ply % 2 === 0 ? 'white' : 'black';
  const opponentColor: Color | null = myColor ? (myColor === 'white' ? 'black' : 'white') : null;
  const orientation: Color = (myColor ?? 'white') === 'white' ? (flipped ? 'black' : 'white') : (flipped ? 'white' : 'black');

  useTick(100, active);

  const positions = useMemo(() => buildPositions(game.uci), [game.uci]);
  const index = Math.min(viewPly ?? game.ply, positions.length - 1);
  const live = index === game.ply;
  const shown = positions[index];

  const boardState = useMemo(() => {
    const chess = new Chess(shown.fen);
    return { check: chess.inCheck(), dests: legalDests(chess), turn: (chess.turn() === 'w' ? 'white' : 'black') as Color };
  }, [shown.fen]);
  const canMove = active && live && myColor === turn;
  // Stable props, so the memoised board and move list skip the clock's ten renders a second.
  const lastMove = useMemo<[string, string] | null>(() => (shown.move ? [shown.move.from, shown.move.to] : null), [shown.move]);
  const onBoardMove = useCallback((from: string, to: string, promotion?: string) => void move(from, to, promotion), [move]);
  const onSelectPly = useCallback((ply: number) => setViewPly(ply >= game.ply ? null : ply), [game.ply]);

  // Clock repaint and flag claims
  const clockState = {
    whiteMs: game.white_ms, blackMs: game.black_ms, incrementMs: game.inc_seconds * 1000, turn,
    turnStartedAt: game.turn_started_at ? Date.parse(game.turn_started_at) : null,
  };
  const now = serverNow();
  const clockRunning = active && game.ply >= CLOCK_START_PLY;
  // Before White's first move the server charges no time, so the clocks must not tick either.
  const remaining = (color: Color) => (clockRunning ? remainingMs(clockState, color, now) : color === 'white' ? game.white_ms : game.black_ms);
  const claimable = active && (fallenFlag(clockState, game.ply, now) !== null || firstMoveExpired(clockState, game.ply, now));
  useEffect(() => {
    if (!claimable) return;
    const run = () => { void act('flag').catch(() => undefined); };
    run();
    const timer = window.setInterval(run, 1500);
    return () => window.clearInterval(timer);
  }, [claimable, act]);

  // Sounds
  useMoveSound(positions, index);
  const previousPly = useRef(game.ply);
  const previousStatus = useRef(game.status);
  const lowSounded = useRef(false);
  useEffect(() => {
    // A move made while looking at an earlier position does not change the board.
    if (!live && game.ply > previousPly.current) {
      const san = game.san[game.san.length - 1] ?? '';
      void play(san.includes('x') ? 'Capture' : 'Move', settings.sound, settings.volume);
    }
    previousPly.current = game.ply;
  }, [live, game.ply, game.san, settings.sound, settings.volume]);
  useEffect(() => {
    if (previousStatus.current === 'active' && game.status !== 'active') void play('GenericNotify', settings.sound, settings.volume);
    previousStatus.current = game.status;
  }, [game.status, settings.sound, settings.volume]);
  const myRemaining = myColor ? remaining(myColor) : Infinity;
  useEffect(() => {
    if (clockRunning && myColor === turn && myRemaining < 10_000 && !lowSounded.current) {
      lowSounded.current = true;
      void play('LowTime', settings.sound, settings.volume);
    }
    if (myRemaining >= 10_000) lowSounded.current = false;
  }, [clockRunning, myColor, turn, myRemaining, settings.sound, settings.volume]);

  // Surface server errors as toasts; they do not move the layout.
  useEffect(() => { if (error) { toast(error, 'error'); clearError(); } }, [error, toast, clearError]);

  // Keyboard navigation through the moves
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, [role="dialog"]')) return;
      const go = (ply: number) => { event.preventDefault(); setViewPly(ply >= game.ply ? null : Math.max(0, ply)); };
      if (event.key === 'ArrowLeft') go(index - 1);
      else if (event.key === 'ArrowRight') go(index + 1);
      else if (event.key === 'ArrowUp' || event.key === 'Home') go(0);
      else if (event.key === 'ArrowDown' || event.key === 'End') go(game.ply);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, game.ply]);

  // Both players follow the rematch into the new game.
  useEffect(() => {
    if (game.rematch_game_id && myColor) navigate(`/game/${game.rematch_game_id}`);
  }, [game.rematch_game_id, myColor, navigate]);

  // New game, same component: reset the view.
  useEffect(() => { setViewPly(null); setDismissedEnd(false); setFlipped(false); }, [game.id]);

  const title = active && myColor === turn ? '(Tocca a te) Partita · TaxChess' : 'Partita · TaxChess';
  useDocumentTitle(title);

  const run = useCallback(async (action: string, body?: unknown) => {
    setBusy(true);
    try { await act(action, body); } catch { /* shown as a toast by the hook */ } finally { setBusy(false); }
  }, [act]);

  const topColor: Color = orientation === 'white' ? 'black' : 'white';
  const bottomColor: Color = orientation;
  const captured = useMemo(() => capturedPieces(shown.fen), [shown.fen]);

  const strip = (color: Color) => {
    const profile = color === 'white' ? game.white : game.black;
    const mine = color === 'white' ? captured.capturedByWhite : captured.capturedByBlack;
    const advantage = color === 'white' ? captured.balance : -captured.balance;
    return (
      <PlayerStrip
        profile={profile} category={game.category} rating={color === 'white' ? game.white_rating : game.black_rating}
        remaining={remaining(color)} running={clockRunning && turn === color} pieceSet={settings.pieceSet}
        capturedColor={color === 'white' ? 'b' : 'w'} captured={mine} advantage={Math.max(0, advantage)} playing={active}
      />
    );
  };

  const drawFromOpponent = active && opponentColor !== null && game.draw_offer_by === opponentColor;
  const drawFromMe = active && myColor !== null && game.draw_offer_by === myColor;
  const rematchState = game.rematch_by === null ? 'idle' : game.rematch_by === myId ? 'waiting' : 'offered';

  const share = async () => {
    try { await navigator.clipboard.writeText(window.location.href); toast('Link copiato'); }
    catch { toast('Copia non riuscita: seleziona il link dalla barra degli indirizzi.', 'error'); }
  };

  return (
    <>
      <div className="table">
        <section className="board-col" aria-label="Scacchiera">
          {strip(topColor)}
          <div className="board-wrap">
            {!connected && active && <div className="reconnect" role="status">Riconnessione…</div>}
            <Board
              fen={shown.fen} orientation={orientation} lastMove={lastMove}
              check={boardState.check} dests={canMove ? boardState.dests : null} playerColor={active && live ? myColor : null} turn={boardState.turn}
              settings={settings} onMove={onBoardMove}
            />
          </div>
          {strip(bottomColor)}
        </section>

        <aside className="side">
          <div className="side-head">
            <div className="strip-name"><CategoryIcon category={game.category} size={22} />{formatControl({ base: game.base_seconds, inc: game.inc_seconds })} · {CATEGORY_LABEL[game.category]}</div>
            <span className="muted row-info">{game.rated ? 'Classificata' : 'Amichevole'}{!active && game.status === 'finished' ? ` · ${game.result}` : ''}{!myColor && <> · <IconEye size={17} />Stai guardando</>}</span>
          </div>
          {drawFromOpponent && (
            <div className="offer" role="alertdialog" aria-label="Proposta di patta">L'avversario propone la patta
              <div className="offer-actions">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run('draw', { action: 'accept' })}>Accetta</button>
                <button type="button" className="btn" disabled={busy} onClick={() => void run('draw', { action: 'decline' })}>Rifiuta</button>
              </div>
            </div>
          )}
          <MoveList san={game.san} current={index} onSelect={onSelectPly} />
          <div className="side-foot">
            <div className="controls">
              <button type="button" className="btn btn-icon" onClick={() => setViewPly(0)} disabled={index === 0} aria-label="Prima posizione"><IconFirst size={20} /></button>
              <button type="button" className="btn btn-icon" onClick={() => setViewPly(Math.max(0, index - 1))} disabled={index === 0} aria-label="Mossa precedente"><IconPrev size={20} /></button>
              <button type="button" className="btn btn-icon" onClick={() => setViewPly(index + 1 >= game.ply ? null : index + 1)} disabled={live} aria-label="Mossa successiva"><IconNext size={20} /></button>
              <button type="button" className="btn btn-icon" onClick={() => setViewPly(null)} disabled={live} aria-label="Ultima posizione"><IconLast size={20} /></button>
            </div>
            <div className="game-actions">
              <button type="button" className="btn" onClick={() => setFlipped((value) => !value)}><IconFlip size={18} />Ruota</button>
              <button type="button" className="btn" onClick={() => void share()}><IconShare size={18} />Condividi</button>
              {!myId && <button type="button" className="btn btn-primary wide" onClick={() => void signIn()}><IconLogin size={18} />Accedi per giocare</button>}
              {active && myColor && game.ply < 2 && <button type="button" className="btn btn-danger wide" disabled={busy} onClick={() => void run('abort')}>Annulla partita</button>}
              {active && myColor && game.ply >= 2 && (
                <>
                  <button type="button" className="btn" disabled={busy || drawFromMe} onClick={() => void run('draw', { action: 'offer' })}>{drawFromMe ? 'Patta proposta' : 'Proponi patta'}</button>
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => (settings.confirmResign ? setConfirmResign(true) : void run('resign'))}><IconFlag size={18} />Abbandona</button>
                </>
              )}
              {!active && game.status === 'finished' && <Link className="btn btn-primary wide" to={`/analysis/${game.id}`}><IconBrain size={18} />Analisi della partita</Link>}
              {!active && dismissedEnd && myColor && (
                <button type="button" className="btn wide" onClick={() => setDismissedEnd(false)}>Mostra risultato</button>
              )}
            </div>
          </div>
        </aside>
      </div>

      {!active && !dismissedEnd && (
        <EndCard game={game} myColor={myColor} onClose={() => setDismissedEnd(true)} busy={busy} rematchState={rematchState} onRematch={() => void run('rematch')} />
      )}
      {confirmResign && (
        <Dialog title="Abbandonare la partita?" onClose={() => setConfirmResign(false)}>
          <p className="muted">Perderai la partita{game.rated ? ' e punti rating' : ''}.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setConfirmResign(false)}>Continua a giocare</button>
            <button type="button" className="btn btn-danger" onClick={() => { setConfirmResign(false); void run('resign'); }}>Abbandona</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
