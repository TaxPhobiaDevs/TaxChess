import { Chess } from 'chess.js';
import { START_FEN } from '@shared/game-rules';

export interface Position {
  fen: string;
  /** The move that led here, or null for the start position. */
  move: { from: string; to: string; san: string; uci: string } | null;
}

/** Every position of a game: index 0 is the start, index n is after ply n. */
export function buildPositions(uci: string[]): Position[] {
  const chess = new Chess(START_FEN);
  const positions: Position[] = [{ fen: START_FEN, move: null }];
  for (const text of uci) {
    const move = chess.move({ from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] });
    positions.push({ fen: chess.fen(), move: { from: move.from, to: move.to, san: move.san, uci: text } });
  }
  return positions;
}

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const START_COUNTS: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };

/** Pieces each side has captured, derived from what is missing on the board, and the material balance (white minus black). */
export function capturedPieces(fen: string) {
  const board = fen.split(' ')[0];
  const count = (letter: string) => (board.match(new RegExp(letter, 'g')) ?? []).length;
  const capturedByWhite: string[] = []; // black pieces missing
  const capturedByBlack: string[] = [];
  let balance = 0;
  for (const role of Object.keys(START_COUNTS)) {
    const blackMissing = Math.max(0, START_COUNTS[role] - count(role));
    const whiteMissing = Math.max(0, START_COUNTS[role] - count(role.toUpperCase()));
    for (let i = 0; i < blackMissing; i += 1) capturedByWhite.push(role);
    for (let i = 0; i < whiteMissing; i += 1) capturedByBlack.push(role);
    balance += (whiteMissing * -1 + blackMissing) * VALUES[role];
  }
  const order = ['q', 'r', 'b', 'n', 'p'];
  const sort = (list: string[]) => list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return { capturedByWhite: sort(capturedByWhite), capturedByBlack: sort(capturedByBlack), balance };
}
