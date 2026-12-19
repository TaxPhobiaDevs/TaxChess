import { useEffect, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import type { Color } from '@shared/clock';
import type { UserSettings } from '@shared/types';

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
  shapes?: Array<{ orig: string; dest?: string; brush: string }>;
}

const ANIMATION_MS = { off: 0, fast: 110, normal: 200, slow: 380 } as const;

export function Board({ fen, orientation, lastMove, check, dests, playerColor, turn, settings, onMove, shapes }: BoardProps) {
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
      drawable: { enabled: true, visible: true },
      events: {},
    });
    ground.current = api;
    return () => { api.destroy(); ground.current = null; };
  }, []);

  useEffect(() => {
    const api = ground.current;
    if (!api) return;
    const interactive = playerColor !== null;
    const myTurn = interactive && playerColor === turn;
    const config: Config = {
      fen,
      orientation,
      turnColor: turn,
      check,
      lastMove: (lastMove ?? undefined) as Key[] | undefined,
      coordinates: settings.coordinates,
      viewOnly: !interactive,
      animation: { enabled: settings.animation !== 'off', duration: ANIMATION_MS[settings.animation] },
      highlight: { lastMove: settings.highlights, check: true },
      movable: {
        free: false,
        color: myTurn ? playerColor : undefined,
        dests: (myTurn && dests ? dests : new Map()) as Map<Key, Key[]>,
        showDests: settings.highlights,
        events: {
          after: (from, to) => {
            const piece = api.state.pieces.get(to);
            const lastRank = to[1] === '8' || to[1] === '1';
            if (piece?.role === 'pawn' && lastRank) {
              if (settingsRef.current.autoQueen) onMoveRef.current(from, to, 'q');
              else setPromotion({ from, to });
              return;
            }
            onMoveRef.current(from, to);
          },
        },
      },
      premovable: {
        enabled: settings.premoves && interactive,
        showDests: settings.highlights,
        events: {},
      },
      drawable: { autoShapes: (shapes ?? []).map((shape) => ({ orig: shape.orig as Key, dest: shape.dest as Key | undefined, brush: shape.brush })) },
    };
    // chessground only builds the coordinates when it redraws from scratch, so set() alone never shows or hides them.
    const coordinatesChanged = api.state.coordinates !== settings.coordinates;
    api.set(config);
    if (coordinatesChanged) api.redrawAll();
    // A premove set while waiting is played as soon as it becomes our turn.
    if (myTurn) api.playPremove();
  }, [fen, orientation, lastMove, check, dests, playerColor, turn, settings, shapes]);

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
    <div className={`board-frame ${settings.highlights ? '' : 'no-highlights'}`} data-pieces={settings.pieceSet} data-theme={settings.boardTheme}>
      <div ref={host} style={{ width: '100%', height: '100%' }} />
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
