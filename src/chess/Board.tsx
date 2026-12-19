import { useEffect, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import type { Color } from '@shared/clock';
import type { UserSettings } from '@shared/types';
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

export function Board({ fen, orientation, lastMove, check, dests, playerColor, turn, settings, onMove, marks, badge }: BoardProps) {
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
      // BoardMarks draws the arrows.
      drawable: { enabled: false, visible: false },
    });
    ground.current = api;
    return () => { api.destroy(); ground.current = null; };
  }, []);

  const drawn = useDrawing(frame, ground, fen);
  // Callers build this pair on every render: a plain string keeps a ticking clock from resetting the board.
  const lastMoveKeys = lastMove?.join(' ') ?? '';

  useEffect(() => {
    const api = ground.current;
    if (!api) return;
    const myTurn = playerColor !== null && playerColor === turn;
    const config: Config = {
      fen,
      orientation,
      turnColor: turn,
      check,
      lastMove: (lastMoveKeys ? lastMoveKeys.split(' ') : undefined) as Key[] | undefined,
      coordinates: settings.coordinates,
      animation: { enabled: settings.animation !== 'off', duration: ANIMATION_MS[settings.animation] },
      highlight: { lastMove: settings.highlights, check: true },
      movable: {
        free: false,
        // Also set while waiting: chessground needs it to accept premoves. Never use viewOnly for spectators, because
        // a board flipped while view-only is rebuilt without mouse handlers and stays dead.
        color: playerColor ?? undefined,
        dests: (myTurn && dests ? dests : new Map()) as Map<Key, Key[]>,
        showDests: settings.highlights,
        events: {
          after: (from, to, metadata) => {
            const piece = api.state.pieces.get(to);
            const lastRank = to[1] === '8' || to[1] === '1';
            if (piece?.role === 'pawn' && lastRank) {
              if (settingsRef.current.autoQueen || metadata.premove) onMoveRef.current(from, to, 'q');
              else setPromotion({ from, to });
              return;
            }
            onMoveRef.current(from, to);
          },
        },
      },
      premovable: {
        enabled: settings.premoves && playerColor !== null,
        showDests: settings.highlights,
        events: {},
      },
    };
    // chessground only builds the coordinates when it redraws from scratch, so set() alone never shows or hides them.
    const coordinatesChanged = api.state.coordinates !== settings.coordinates;
    api.set(config);
    if (coordinatesChanged) api.redrawAll();
    // A premove set while waiting is played as soon as it becomes our turn.
    if (myTurn) api.playPremove();
    else if (playerColor === null || !settings.premoves) api.cancelPremove();
  }, [fen, orientation, lastMoveKeys, check, dests, playerColor, turn, settings]);

  // If the position changes under an open promotion dialog (for example the game ends), drop it and resync.
  useEffect(() => { setPromotion(null); }, [fen]);

  const choosePromotion = (role: 'q' | 'r' | 'b' | 'n') => {
    if (!promotion) return;
    const { from, to } = promotion;
    setPromotion(null);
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
    <div ref={frame} className={`board-frame ${settings.highlights ? '' : 'no-highlights'} ${playerColor ? '' : 'is-static'} ${badge ? `cls-${badge.value}` : ''}`} data-pieces={settings.pieceSet} data-theme={settings.boardTheme}>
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
}

function MoveBadge({ square, value, orientation }: { square: string; value: MoveClass; orientation: Color }) {
  const [x, y] = squareCentre(square, orientation);
  // On the top rank and the right file the corner is outside the board, so the badge moves inwards.
  const left = Math.min(x + 0.46, 7.8);
  const top = Math.max(y - 0.46, 0.2);
  return <span key={square + value} className="board-badge" style={{ left: `${left * 12.5}%`, top: `${top * 12.5}%` }}><ClassIcon value={value} /></span>;
}
