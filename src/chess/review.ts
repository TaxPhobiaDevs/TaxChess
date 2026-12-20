import { Chess, type Move, type Square } from 'chess.js';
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

/** The side to move's capture on `square` with its cheapest piece, if it has a legal one. Generating every move would be far slower. */
function cheapestCapture(chess: Chess, square: Square): Move | undefined {
  const attackers = chess.attackers(square, chess.turn()).sort((a, b) => VALUES[chess.get(a)!.type] - VALUES[chess.get(b)!.type]);
  for (const from of attackers) {
    const capture = chess.moves({ square: from, verbose: true }).find((move) => move.to === square);
    if (capture) return capture;
  }
  return undefined;
}

/** Best material result for the side to move when it captures on `square`, trading with its cheapest pieces first. */
function exchangeGain(chess: Chess, square: Square): number {
  const target = chess.get(square);
  if (!target || target.color === chess.turn()) return 0;
  const capture = cheapestCapture(chess, square);
  if (!capture) return 0;
  chess.move(capture);
  const gain = VALUES[target.type] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** The pieces the side to move could capture. */
const targets = (chess: Chess) => chess.board().flat().filter((piece) => piece !== null && piece.color !== chess.turn()) as Array<{ square: Square; type: string }>;

/** Material the side to move wins at once with its best capture. */
const bestGain = (chess: Chess) => Math.max(0, ...targets(chess).map(({ square }) => exchangeGain(chess, square)));

/** Less than this is an even trade: a knight for a bishop, or a piece for enough pawns. */
const SACRIFICE = 2;

/** True when the opponent can take a piece (not a pawn) and the mover cannot win the material straight back, there or elsewhere. */
function offersPiece(after: Chess, move: Move): boolean {
  const won = move.captured ? VALUES[move.captured] : 0;
  return targets(after).some(({ square, type }) => {
    if (type === 'p' || VALUES[type] - won < SACRIFICE || exchangeGain(after, square) - won < SACRIFICE) return false;
    after.move(cheapestCapture(after, square)!);
    const lost = VALUES[type] - won - bestGain(after);
    after.undo();
    return lost >= SACRIFICE;
  });
}

/** Free play in the review judges the same moves again at every search depth. */
const sacrifices = new Map<string, boolean>();

/** True when the move gives up a piece that another move would have kept: a piece lost anyway is not a sacrifice. */
function isSacrifice(after: Chess, move: Move): boolean {
  const key = move.before + move.lan;
  const known = sacrifices.get(key);
  if (known !== undefined) return known;
  const before = new Chess(move.before);
  const result = offersPiece(after, move) && before.moves({ verbose: true }).some((other) => {
    if (other.lan === move.lan) return false;
    before.move(other);
    const keeps = !offersPiece(before, other);
    before.undo();
    return keeps;
  });
  sacrifices.set(key, result);
  return result;
}

/** Losses in win probability from which a move is an inaccuracy, a mistake and a blunder. */
const INACCURACY = 5;
const MISTAKE = 10;
const BLUNDER = 20;
/** Above this win probability (about +7) the game is already won, so no single move is special. */
const WINNING = winPercent({ cp: 700 });
/** Longer mates come and go with the search depth, so missing or allowing one says little. */
const SHORT_MATE = 5;

/**
 * The least a move costs because of forced mates. Win probability alone hides them: in a lost position, walking into
 * mate in one costs next to nothing. Scores are from White's point of view.
 */
function mateLoss(before: Score, after: Score, side: Color): number {
  const sign = side === 'white' ? 1 : -1;
  // Above zero the mover mates, below zero the mover is mated.
  const mateBefore = (before.mate ?? 0) * sign;
  const mateAfter = (after.mate ?? 0) * sign;
  if (mateAfter < 0) {
    if (mateBefore < 0) {
      const hurried = mateAfter - mateBefore;
      return hurried >= SHORT_MATE ? MISTAKE : hurried >= 2 ? INACCURACY : 0;
    }
    const cp = mateBefore > 0 ? Infinity : (before.cp ?? 0) * sign;
    if (mateAfter === -1 || cp > -700) return BLUNDER;
    if (cp > -1000) return MISTAKE;
    return mateAfter >= -SHORT_MATE ? INACCURACY : 0;
  }
  return mateBefore > 0 && mateBefore <= SHORT_MATE && !mateAfter ? INACCURACY : 0;
}

/** Accuracy of one move from the win probability it lost (Lichess formula). */
const moveAccuracy = (loss: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Accuracy of each side over the game (Lichess method): moves in tense phases weigh more than quiet ones, and the
 * harmonic mean keeps a few blunders from drowning among many easy moves.
 */
function gameAccuracy(chances: number[], losses: number[]): Record<Color, number> {
  const size = Math.max(2, Math.min(8, Math.floor(losses.length / 10)));
  const weights = losses.map((_, i) => {
    const start = Math.max(0, i + 2 - size);
    const window = chances.slice(start, start + size);
    const centre = mean(window);
    return Math.max(0.5, Math.min(12, Math.sqrt(mean(window.map((value) => (value - centre) ** 2)))));
  });
  const of = (parity: number) => {
    const own = losses.map((loss, i) => ({ accuracy: moveAccuracy(loss), weight: weights[i] })).filter((_, i) => i % 2 === parity);
    if (!own.length) return 100;
    const weighted = own.reduce((sum, { accuracy, weight }) => sum + accuracy * weight, 0) / own.reduce((sum, { weight }) => sum + weight, 0);
    const harmonic = own.length / own.reduce((sum, { accuracy }) => sum + 1 / Math.max(1, accuracy), 0);
    return (weighted + harmonic) / 2;
  };
  return { white: of(0), black: of(1) };
}

const SUSPICIOUS_ACCURACY = 97;
/** Short games and openings say nothing, so this many moves out of the book are needed. */
const MIN_OWN_MOVES = 10;

/** `results[i]` is the search of the position after ply i (index 0 is the start). `uci[i]` is the move that leads to results[i + 1]. */
export function reviewGame(uci: string[], results: SearchResult[], book: OpeningBook = {}): Review {
  const classes: MoveClass[] = [];
  const losses: number[] = [];
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const ownMoves = { white: 0, black: 0 };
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
    const secondBest = chance(i, 1, color);
    const scoreBefore = results[i]?.lines[0]?.score ?? {};
    const scoreAfter = results[i + 1]?.lines[0]?.score ?? {};

    // Taking a piece left hanging is right but obvious.
    const freePiece = exchangeGain(chess, played.slice(2, 4) as Square) >= SACRIFICE;
    const move = chess.move({ from: played.slice(0, 2), to: played.slice(2, 4), promotion: played[4] });
    const mates = chess.isCheckmate();
    const isBest = results[i]?.best === played || mates;
    // The engine's own choice costs nothing: a lower score after it only means the deeper search saw more.
    const loss = isBest ? 0 : Math.max(0, before - after, mateLoss(scoreBefore, scoreAfter, color));
    const name = book[chess.fen().split(' ').slice(0, 2).join(' ')];
    inBook = inBook && name !== undefined;
    if (inBook && name) opening = name;

    const recaptures = Boolean(move.captured && previous?.captured && previous.to === move.to);
    const opponent: Color = color === 'white' ? 'black' : 'white';
    const reply = results[i + 1]?.best;
    const replyChance = chance(i + 1, 0, opponent);
    const otherReplyChance = chance(i + 1, 1, opponent);
    const onlyOneReply = replyChance !== null && otherReplyChance !== null && replyChance - otherReplyChance >= 20 && reply?.slice(2, 4) !== move.to;
    const opponentErred = i > 0 && losses[i - 1] >= MISTAKE;

    const allowsMate = (scoreAfter.mate ?? 0) * (color === 'white' ? 1 : -1) < 0;
    const hadMate = (scoreBefore.mate ?? 0) * (color === 'white' ? 1 : -1) > 0;
    // What the mover had without this move.
    const alternative = (isBest ? secondBest : before) ?? 0;

    let value: MoveClass;
    // The book also holds famous traps: losing to one is still a blunder.
    if (inBook && loss < BLUNDER) value = 'book';
    else if (loss < 2 && after >= 50 && alternative < WINNING && isSacrifice(chess, move)) value = 'brilliant';
    else if (isBest && !mates && !recaptures && !freePiece && secondBest !== null && secondBest < WINNING && before >= 40 && before - secondBest >= 15) value = 'great';
    else if (isBest) value = 'best';
    // A mate or the opponent's slip went unused, without making things worse than they were.
    else if (loss >= MISTAKE && !allowsMate && ((hadMate && after >= 50) || (opponentErred && after >= before - losses[i - 1] - 5))) value = 'miss';
    else if (loss >= BLUNDER) value = 'blunder';
    else if (loss >= MISTAKE) value = 'mistake';
    else if (loss >= INACCURACY) value = 'inaccuracy';
    else if (onlyOneReply) value = 'tricky';
    else if (loss >= 2) value = 'good';
    else value = 'excellent';

    classes.push(value);
    losses.push(loss);
    counts[color][value] += 1;
    if (!inBook) ownMoves[color] += 1;
    previous = move;
  });

  const chances = results.map(({ lines }) => (lines[0] ? winPercent(lines[0].score) : 50));
  const accuracy = gameAccuracy(chances, losses);
  const isSuspicious = (color: Color) => accuracy[color] >= SUSPICIOUS_ACCURACY && ownMoves[color] >= MIN_OWN_MOVES;
  return {
    classes, losses, counts, accuracy, opening,
    suspicious: { white: isSuspicious('white'), black: isSuspicious('black') },
  };
}
