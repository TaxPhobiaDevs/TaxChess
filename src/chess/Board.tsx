import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import { read } from '@lichess-org/chessground/fen';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import type { Color } from '@shared/clock';
import type { UserSettings } from '@shared/types';
import { afterPremoves, castlingOf, premoveDests, withCastlingTargets, type BoardMove } from './board-moves';
import { BoardMarks, squareCentre, type Mark } from './BoardMarks';
import { ClassIcon } from './ClassIcon';
import type { MoveClass } from './review';
import { useDrawing } from './useDrawing';

export interface BoardProps {
  fen: string;
  orientation: Color;
  lastMove?: [string, string] | null;
  check: boolean;
  /** Legal moves for the side to move; null when the viewer cannot move. */
  dests: Map<string, string[]> | null;
  /** The colour the viewer plays, or null for spectators and review. */
  playerColor: Color | null;
  turn: Color;
  settings: UserSettings;
  /** Called when the viewer finishes a move. */
  onMove: (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => void;
  /** Arrows and squares shown by the page itself, such as the engine's best move. */
  marks?: Mark[];
  /** Review badge on the square of the last move. */
  badge?: { square: string; value: MoveClass } | null;
}

const ANIMATION_MS = { off: 0, fast: 110, normal: 200, slow: 380 } as const;

// Memoised: the game page re-renders ten times a second for the clocks, the board only needs to when its props change.
export const Board = memo(function Board({ fen, orientation, lastMove, check, dests, playerColor, turn, settings, onMove, marks, badge }: BoardProps) {
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const ground = useRef<Api | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    if (!host.current) return;
    const api = Chessground(host.current, {
      animation: { enabled: true, duration: 200 },
      draggable: { enabled: true, showGhost: true, distance: 3 },
      highlight: { lastMove: true, check: true },
      // Castling is completed by the next position, so the rook slides too.
      autoCastle: false,
      // BoardMarks draws the arrows.
      drawable: { enabled: false, visible: false },
    });
    ground.current = api;
    return () => { api.destroy(); ground.current = null; };
  }, []);

  // Premoves wait here in order: the board shows the position after all of them, and each turn plays the first one.
  const [queue, setQueue] = useState<BoardMove[]>([]);
  /** Position the last move was sent from. Seeing it again means the move was refused, so the queue no longer holds. */
  const sentFrom = useRef('');
  const myTurn = playerColor !== null && playerColor === turn;
  const premoving = playerColor !== null && !myTurn && settings.premoves;
  const shownFen = useMemo(() => (queue.length ? afterPremoves(fen, queue) : fen), [fen, queue]);
  const legal = useMemo(() => (myTurn && dests ? withCastlingTargets(dests, read(fen)) : new Map<string, string[]>()), [myTurn, dests, fen]);
  const latest = useRef({ shownFen, legal, premoving, fen });
  latest.current = { shownFen, legal, premoving, fen };

  const cancelQueue = useCallback(() => {
    if (!queue.length) return false;
    setQueue([]);
    return true;
  }, [queue.length]);
  const drawn = useDrawing(frame, ground, fen, cancelQueue);
  // Callers build this pair on every render: a plain string keeps a ticking clock from resetting the board.
  const lastMoveKeys = lastMove?.join(' ') ?? '';

  const onUserMove = useRef((_move: BoardMove) => {});
  onUserMove.current = (move) => {
    const api = ground.current;
    if (!api) return;
    const now = latest.current;
    const before = read(now.shownFen);
    if (!now.premoving && !now.legal.get(move.from)?.includes(move.to)) {
      // The position changed while the piece was being dropped.
      api.set({ fen: now.shownFen });
      return;
    }
    const castling = castlingOf(before, move);
    if (castling) {
      // Put the rook back where it was, so the next position makes it slide. A dragged king is already in place.
      const pieces = new Map(before);
      if (api.state.stats.dragged) {
        pieces.set(castling.king.to as Key, pieces.get(castling.king.from as Key)!);
        pieces.delete(castling.king.from as Key);
      }
      api.state.pieces = pieces;
    }
    const played = castling?.king ?? move;
    if (now.premoving) { setQueue((current) => [...current, played]); return; }
    if (before.get(move.from as Key)?.role === 'pawn' && /[18]$/.test(move.to) && !settingsRef.current.autoQueen) { setPromotion(played); return; }
    sentFrom.current = now.fen;
    onMoveRef.current(played.from, played.to, before.get(move.from as Key)?.role === 'pawn' && /[18]$/.test(move.to) ? 'q' : undefined);
  };

  useEffect(() => {
    const api = ground.current;
    if (!api) return;
    if (queue.length && !premoving) {
      const [next, ...rest] = queue;
      if (myTurn && fen !== sentFrom.current && legal.get(next.from)?.includes(next.to)) {
        const promotes = read(fen).get(next.from as Key)?.role === 'pawn' && /[18]$/.test(next.to);
        sentFrom.current = fen;
        setQueue(rest);
        onMoveRef.current(next.from, next.to, promotes ? 'q' : undefined);
      } else setQueue([]);
      return;
    }
    const pieces = read(shownFen);
    const config: Config = {
      fen: shownFen,
      orientation,
      // While premoving the board believes it is the player's turn: the queue, not chessground, holds the moves.
      turnColor: premoving ? playerColor : turn,
      // A colour, not true: true would mark the king of turnColor, which is the player's own while premoving.
      check: check && !queue.length ? turn : false,
      lastMove: (lastMoveKeys ? lastMoveKeys.split(' ') : undefined) as Key[] | undefined,
      coordinates: settings.coordinates,
      animation: { enabled: settings.animation !== 'off', duration: ANIMATION_MS[settings.animation] },
      highlight: {
        lastMove: settings.highlights, check: true,
        custom: new Map(queue.flatMap(({ from, to }) => [[from, 'current-premove'], [to, 'current-premove']] as Array<[Key, string]>)),
      },
      // Never use viewOnly for spectators: a board flipped while view-only is rebuilt without mouse handlers and stays dead.
      movable: {
        free: false,
        color: myTurn || premoving ? playerColor ?? undefined : undefined,
        dests: (premoving ? premoveDests(api.state, pieces, playerColor) : legal) as Map<Key, Key[]>,
        showDests: settings.highlights,
        events: { after: (from, to) => onUserMove.current({ from, to }) },
      },
      premovable: { enabled: false },
    };
    // chessground only builds the coordinates when it redraws from scratch, so set() alone never shows or hides them.
    const coordinatesChanged = api.state.coordinates !== settings.coordinates;
    api.set(config);
    if (coordinatesChanged) api.redrawAll();
  }, [fen, shownFen, queue, orientation, lastMoveKeys, check, legal, playerColor, turn, myTurn, premoving, settings]);

  // If the position changes under an open promotion dialog (for example the game ends), drop it and resync.
  useEffect(() => { setPromotion(null); }, [fen]);

  const choosePromotion = (role: 'q' | 'r' | 'b' | 'n') => {
    if (!promotion) return;
    const { from, to } = promotion;
    setPromotion(null);
    sentFrom.current = fen;
    onMoveRef.current(from, to, role);
  };

  const cancelPromotion = () => {
    setPromotion(null);
    // Put the pawn back by re-applying the server position.
    ground.current?.set({ fen, lastMove: (lastMove ?? undefined) as Key[] | undefined });
  };

  const prefix = playerColor ?? orientation;
  const letters = { q: 'Q', r: 'R', b: 'B', n: 'N' } as const;
  return (
    <div ref={frame} className={`board-frame ${settings.highlights ? '' : 'no-highlights'} ${playerColor ? '' : 'is-static'} ${premoving ? 'is-premoving' : ''} ${badge ? `cls-${badge.value}` : ''}`} data-pieces={settings.pieceSet} data-theme={settings.boardTheme}
      // Chessground remembers where the board is on the page: measure again, in case the layout moved it.
      onPointerDownCapture={() => ground.current?.state.dom.bounds.clear()}>
      <div ref={host} style={{ width: '100%', height: '100%' }} />
      <BoardMarks marks={marks ? [...marks, ...drawn] : drawn} orientation={orientation} />
      {badge && <MoveBadge {...badge} orientation={orientation} />}
      {promotion && (
        <div className="promo" onMouseDown={(event) => { if (event.target === event.currentTarget) cancelPromotion(); }}>
          <div className="promo-choices" role="group" aria-label="Scegli il pezzo di promozione">
            {(['q', 'n', 'r', 'b'] as const).map((role) => (
              <button key={role} type="button" className="btn" onClick={() => choosePromotion(role)} aria-label={{ q: 'Donna', n: 'Cavallo', r: 'Torre', b: 'Alfiere' }[role]}>
                <img src={`/pieces/${settings.pieceSet}/${prefix[0]}${letters[role]}.svg`} alt="" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

function MoveBadge({ square, value, orientation }: { square: string; value: MoveClass; orientation: Color }) {
  const [x, y] = squareCentre(square, orientation);
  // On the top rank and the right file the corner is outside the board, so the badge moves inwards.
  const left = Math.min(x + 0.46, 7.8);
  const top = Math.max(y - 0.46, 0.2);
  return <span key={square + value} className="board-badge" style={{ left: `${left * 12.5}%`, top: `${top * 12.5}%` }}><ClassIcon value={value} /></span>;
}
