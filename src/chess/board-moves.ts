import { read, write } from '@lichess-org/chessground/fen';
import { premove } from '@lichess-org/chessground/premove';
import type { HeadlessState } from '@lichess-org/chessground/state';
import type { Key, Pieces } from '@lichess-org/chessground/types';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Color } from '@shared/clock';
import type { Chess } from 'chess.js';

export function boardPosition(chess: Chess, queue: BoardMove[]) {
  const fen = chess.fen();
  const turn: Color = chess.turn() === 'w' ? 'white' : 'black';
  // Chessground's turnColor can be the premoving player. Only the real side to move can be in check.
  const check: Color | false = !queue.length && chess.inCheck() ? turn : false;
  return { fen, turn, check, shownFen: queue.length ? afterPremoves(fen, queue) : fen };
}

export function syncBoard(api: Api, config: Config & { check: Color | false }) {
  const coordinatesChanged = config.coordinates !== undefined && api.state.coordinates !== config.coordinates;
  if (config.animation?.enabled === false) api.state.animation.current = undefined;
  api.set(config);
  // A local move clears state.check before React sees it. Only an active animation already painted the move.
  if (coordinatesChanged) api.redrawAll();
  else if (!api.state.animation.current) api.state.dom.redrawNow();
}

export interface BoardMove { from: string; to: string }
export type Dests = Map<string, string[]>;

interface Castling { king: BoardMove; rook: BoardMove }

/** Recognises castling in all its gestures: king two squares away, king onto rook, rook onto king. */
export function castlingOf(pieces: Pieces, { from, to }: BoardMove): Castling | null {
  const moved = pieces.get(from as Key);
  const target = pieces.get(to as Key);
  const rank = from[1];
  if (!moved || rank !== to[1]) return null;
  const ontoOwn = target?.color === moved.color;
  let kingFrom = from;
  let rookFile: string | null = null;
  if (moved.role === 'king') {
    if (ontoOwn && target.role === 'rook') rookFile = to[0];
    else if (!ontoOwn && to[0] === 'g') rookFile = 'h';
    else if (!ontoOwn && to[0] === 'c') rookFile = 'a';
  } else if (moved.role === 'rook' && ontoOwn && target.role === 'king') {
    kingFrom = to;
    rookFile = from[0];
  }
  if (kingFrom !== `e${rank}` || (rookFile !== 'a' && rookFile !== 'h')) return null;
  const short = rookFile === 'h';
  return {
    king: { from: kingFrom, to: `${short ? 'g' : 'c'}${rank}` },
    rook: { from: `${rookFile}${rank}`, to: `${short ? 'f' : 'd'}${rank}` },
  };
}

/** Adds "king onto rook" and "rook onto king" wherever castling is legal. */
export function withCastlingTargets(dests: Dests, pieces: Pieces): Dests {
  const extended = new Map(dests);
  const add = (from: string, to: string) => extended.set(from, [...(extended.get(from) ?? []), to]);
  for (const [from, targets] of dests) {
    if (pieces.get(from as Key)?.role !== 'king') continue;
    for (const to of targets) {
      const castling = castlingOf(pieces, { from, to });
      if (!castling) continue;
      add(from, castling.rook.from);
      add(castling.rook.from, from);
    }
  }
  return extended;
}

/** The pieces after the queued premoves, whatever the opponent does in between. Pawns always become queens. */
export function afterPremoves(fen: string, queue: BoardMove[]): string {
  const pieces = read(fen);
  const shift = ({ from, to }: BoardMove) => {
    const piece = pieces.get(from as Key);
    if (!piece) return;
    pieces.delete(from as Key);
    const promotes = piece.role === 'pawn' && (to[1] === '1' || to[1] === '8');
    pieces.set(to as Key, promotes ? { role: 'queen', color: piece.color } : piece);
  };
  for (const move of queue) {
    const castling = castlingOf(pieces, move);
    if (castling && pieces.get(castling.rook.from as Key)?.role === 'rook') { shift(castling.king); shift(castling.rook); } else shift(move);
  }
  return write(pieces);
}

/** Every square each piece of `color` could reach on its next turn, once the opponent has moved. */
export function premoveDests(state: HeadlessState, pieces: Pieces, color: Color): Dests {
  const waiting = { ...state, pieces, turnColor: color === 'white' ? 'black' : 'white' } as HeadlessState;
  const dests: Dests = new Map();
  for (const [from, piece] of pieces) {
    if (piece.color !== color) continue;
    dests.set(from, premove(waiting, from).filter((to) => {
      const target = pieces.get(to);
      // The opponent cannot move our king away. Rook onto king is a castling gesture.
      return target?.role !== 'king' || target.color !== color || !!castlingOf(pieces, { from, to });
    }));
  }
  return dests;
}
