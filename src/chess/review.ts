import { Chess, type Move } from 'chess.js';
import type { Score, SearchResult } from '@shared/analysis';
import type { Color } from '@shared/clock';

export type MoveClass =
  | 'brilliant' | 'great' | 'tricky' | 'book' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'miss' | 'blunder';

export const CLASS_ORDER: MoveClass[] = ['brilliant', 'great', 'tricky', 'book', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];

export const CLASS_LABEL: Record<MoveClass, string> = {
  brilliant: 'Geniale', great: 'Grande', tricky: 'Insidiosa', book: 'Libro', best: 'Migliore', excellent: 'Ottima', good: 'Buona',
  inaccuracy: 'Imprecisione', mistake: 'Errore', miss: 'Mossa mancata', blunder: 'Errore grave',
};

/** Ends the sentence "Cf3 …" in the review. */
export const CLASS_SENTENCE: Record<MoveClass, string> = {
  brilliant: 'è geniale', great: 'è una grande mossa', tricky: 'è una mossa insidiosa', book: 'è una mossa da libro', best: 'è la mossa migliore',
  excellent: 'è un\'ottima mossa', good: 'è una buona mossa', inaccuracy: 'è un\'imprecisione', mistake: 'è un errore',
  miss: 'è un\'occasione mancata', blunder: 'è un errore grave',
};

/** Win probability for White, 0 to 100 (Lichess curve). */
export function winPercent(score: Score): number {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
  const cp = score.cp ?? 0;
  if (Math.abs(cp) >= 10_000) return cp > 0 ? 100 : 0;
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function formatScore(score: Score): string {
  if (score.mate !== undefined) return score.mate === 0 ? '#' : `${score.mate > 0 ? '' : '-'}M${Math.abs(score.mate)}`;
  if (Math.abs(score.cp ?? 0) >= 10_000) return '#';
  const value = (score.cp ?? 0) / 100;
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
}

/** Opening positions, as built by scripts/build-openings.mjs. */
export type OpeningBook = Record<string, string>;

export interface Review {
  classes: MoveClass[];
  losses: number[];
  accuracy: Record<Color, number>;
  counts: Record<Color, Record<MoveClass, number>>;
  /** Last named opening the game went through. */
  opening: string | null;
  /** Players whose moves are unusually close to the engine's. */
  suspicious: Record<Color, boolean>;
}

const emptyCounts = () => Object.fromEntries(CLASS_ORDER.map((value) => [value, 0])) as Record<MoveClass, number>;

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** Best material result for the side to move when it captures on `square`, trading with its cheapest pieces first. */
function exchangeGain(chess: Chess, square: string): number {
  const captures = chess.moves({ verbose: true }).filter((move) => move.to === square && move.captured);
  if (!captures.length) return 0;
  const cheapest = captures.reduce((a, b) => (VALUES[a.piece] <= VALUES[b.piece] ? a : b));
  chess.move(cheapest);
  const gain = VALUES[cheapest.captured!] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** True when the move leaves a piece (not a pawn) to be taken for clearly less than it is worth. */
function isSacrifice(after: Chess, move: Move): boolean {
  const targets = new Set(after.moves({ verbose: true }).filter((reply) => reply.captured && reply.captured !== 'p').map((reply) => reply.to));
  const won = move.captured ? VALUES[move.captured] : 0;
  return [...targets].some((square) => exchangeGain(after, square) - won >= 2);
}

const FEW_MOVES = 10;

/** Short games and openings say nothing, so only moves out of the book count. */
function looksSuspicious(accuracy: number, ownMoves: number, engineMoves: number): boolean {
  if (ownMoves < FEW_MOVES) return false;
  return accuracy >= 97 || (accuracy >= 93 && engineMoves / ownMoves >= 0.85);
}

/** `results[i]` is the search of the position after ply i (index 0 is the start). `uci[i]` is the move that leads to results[i + 1]. */
export function reviewGame(uci: string[], results: SearchResult[], book: OpeningBook = {}): Review {
  const classes: MoveClass[] = [];
  const losses: number[] = [];
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const accuracySums = { white: 0, black: 0 };
  const moves = { white: 0, black: 0 };
  const ownMoves = { white: 0, black: 0 };
  const engineMoves = { white: 0, black: 0 };
  const chess = new Chess();
  let opening: string | null = null;
  let inBook = true;
  let previous: Move | null = null;

  uci.forEach((played, i) => {
    const color: Color = i % 2 === 0 ? 'white' : 'black';
    /** Win probability of a line for `side`; null when the engine gave no such line. */
    const chance = (index: number, line: number, side: Color): number | null => {
      const score = results[index]?.lines[line]?.score;
      if (!score) return null;
      return side === 'white' ? winPercent(score) : 100 - winPercent(score);
    };
    const before = chance(i, 0, color) ?? 50;
    const after = chance(i + 1, 0, color) ?? 50;
    const loss = Math.max(0, before - after);
    const isBest = results[i]?.best === played;
    const secondBest = chance(i, 1, color);

    const move = chess.move({ from: played.slice(0, 2), to: played.slice(2, 4), promotion: played[4] });
    const name = book[chess.fen().split(' ').slice(0, 2).join(' ')];
    inBook = inBook && name !== undefined;
    if (inBook && name) opening = name;

    const recaptures = Boolean(move.captured && previous?.captured && previous.to === move.to);
    const opponent: Color = color === 'white' ? 'black' : 'white';
    const reply = results[i + 1]?.best;
    const replyChance = chance(i + 1, 0, opponent);
    const otherReplyChance = chance(i + 1, 1, opponent);
    const onlyOneReply = replyChance !== null && otherReplyChance !== null && replyChance - otherReplyChance >= 20 && reply?.slice(2, 4) !== move.to;
    const opponentErred = i > 0 && losses[i - 1] >= 10;

    let value: MoveClass;
    if (inBook) value = 'book';
    else if ((isBest || loss < 2) && after >= 50 && (secondBest ?? 100) < 97 && isSacrifice(chess, move)) value = 'brilliant';
    else if (isBest && !recaptures && secondBest !== null && before - secondBest >= 15) value = 'great';
    else if (isBest) value = 'best';
    // The opponent had just slipped and this move gives the gain back, without making things worse than they were.
    else if (opponentErred && loss >= 10 && after >= before - losses[i - 1] - 5) value = 'miss';
    else if (loss >= 20) value = 'blunder';
    else if (loss >= 10) value = 'mistake';
    else if (loss >= 5) value = 'inaccuracy';
    else if (onlyOneReply) value = 'tricky';
    else if (loss >= 2) value = 'good';
    else value = 'excellent';

    classes.push(value);
    losses.push(loss);
    counts[color][value] += 1;
    moves[color] += 1;
    if (!inBook) {
      ownMoves[color] += 1;
      if (isBest) engineMoves[color] += 1;
    }
    accuracySums[color] += Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
    previous = move;
  });

  const accuracy = {
    white: moves.white ? accuracySums.white / moves.white : 100,
    black: moves.black ? accuracySums.black / moves.black : 100,
  };
  return {
    classes, losses, counts, accuracy, opening,
    suspicious: {
      white: looksSuspicious(accuracy.white, ownMoves.white, engineMoves.white),
      black: looksSuspicious(accuracy.black, ownMoves.black, engineMoves.black),
    },
  };
}
