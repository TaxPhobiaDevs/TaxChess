import { Chess } from 'chess.js';
import type { Color } from './clock.js';

export type Result = '1-0' | '0-1' | '1/2-1/2';
export type Termination =
  | 'checkmate' | 'resignation' | 'timeout' | 'stalemate' | 'insufficient'
  | 'repetition' | 'fifty-moves' | 'agreement' | 'aborted';

export interface Outcome {
  result: Result | null;
  termination: Termination | null;
}

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Outcome of the board itself (no clocks, no resignations). */
export function boardOutcome(chess: Chess): Outcome {
  if (chess.isCheckmate()) {
    return { result: chess.turn() === 'w' ? '0-1' : '1-0', termination: 'checkmate' };
  }
  if (chess.isStalemate()) return { result: '1/2-1/2', termination: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', termination: 'insufficient' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', termination: 'repetition' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', termination: 'fifty-moves' };
  return { result: null, termination: null };
}

/** True when `color` has any mating potential. Used to decide whether a flag fall is a draw. */
export function hasMatingMaterial(fen: string, color: Color): boolean {
  const board = fen.split(' ')[0];
  const mine = color === 'white' ? /[PNBRQ]/g : /[pnbrq]/g;
  const pieces = board.match(mine) ?? [];
  if (pieces.some((p) => /[PRQprq]/.test(p))) return true;
  const knights = pieces.filter((p) => /[Nn]/.test(p)).length;
  const bishops = pieces.filter((p) => /[Bb]/.test(p)).length;
  if (bishops >= 2) return true;
  if (bishops >= 1 && knights >= 1) return true;
  // Opponent pieces other than the king can help a lone knight to be mated (helpmate), as in FIDE: any extra piece counts.
  const theirs = color === 'white' ? /[pnbrq]/g : /[PNBRQ]/g;
  const theirPieces = board.match(theirs) ?? [];
  if (knights >= 2) return true;
  if (knights === 1 || bishops === 1) return theirPieces.length > 0;
  return false;
}

export function scoreFor(result: Result, color: Color): number {
  if (result === '1/2-1/2') return 0.5;
  return (result === '1-0') === (color === 'white') ? 1 : 0;
}

export function colorOfTurn(chess: Chess): Color {
  return chess.turn() === 'w' ? 'white' : 'black';
}

/** Legal destinations as chessground expects them. */
export function legalDests(chess: Chess): Map<string, string[]> {
  const dests = new Map<string, string[]>();
  for (const move of chess.moves({ verbose: true })) {
    const list = dests.get(move.from);
    if (list) list.push(move.to); else dests.set(move.from, [move.to]);
  }
  return dests;
}

export interface UciMove { from: string; to: string; promotion?: string }

export function parseUci(uci: string): UciMove | null {
  const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
  if (!match) return null;
  return { from: match[1], to: match[2], promotion: match[3] };
}

/** Rebuilds a game from its UCI list. Throws if a move is illegal. */
export function replay(uciMoves: string[], startFen = START_FEN): Chess {
  const chess = new Chess(startFen);
  for (const uci of uciMoves) {
    const move = parseUci(uci);
    if (!move) throw new Error(`Invalid move ${uci}`);
    chess.move(move);
  }
  return chess;
}
