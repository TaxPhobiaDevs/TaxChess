import { Chess, type Move, type Square } from 'chess.js';
import type { Score, SearchResult } from '@shared/analysis';
import type { Color } from '@shared/clock';

export type MoveClass =
  | 'brilliant' | 'great' | 'tricky' | 'book' | 'forced' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'miss' | 'blunder';

export const CLASS_ORDER: MoveClass[] = ['brilliant', 'great', 'tricky', 'book', 'forced', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];

export const CLASS_LABEL: Record<MoveClass, string> = {
  brilliant: 'Geniale', great: 'Grande', tricky: 'Insidiosa', book: 'Libro', forced: 'Forzata', best: 'Migliore', excellent: 'Ottima', good: 'Buona',
  inaccuracy: 'Imprecisione', mistake: 'Errore', miss: 'Mossa mancata', blunder: 'Errore grave',
};

/** Ends the sentence "Cf3 …" in the review. */
export const CLASS_SENTENCE: Record<MoveClass, string> = {
  brilliant: 'è geniale', great: 'è una grande mossa', tricky: 'è una mossa insidiosa', book: 'è una mossa da libro', forced: 'è l\'unica mossa possibile', best: 'è la mossa migliore',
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
function offersPiece(after: Chess, move: Move, min: number): boolean {
  const won = move.captured ? VALUES[move.captured] : 0;
  return targets(after).some(({ square, type }) => {
    if (type === 'p' || VALUES[type] - won < min || exchangeGain(after, square) - won < min) return false;
    after.move(cheapestCapture(after, square)!);
    const lost = VALUES[type] - won - bestGain(after);
    after.undo();
    return lost >= min;
  });
}

/** Free play in the review judges the same moves again at every search depth. */
const sacrifices = new Map<string, boolean>();

/** True when the move gives up a piece that another move would have kept: a piece lost anyway is not a sacrifice. */
function isSacrifice(after: Chess, move: Move, min = SACRIFICE): boolean {
  const key = `${move.before}${move.lan}${min}`;
  const known = sacrifices.get(key);
  if (known !== undefined) return known;
  const before = new Chess(move.before);
  const result = offersPiece(after, move, min) && before.moves({ verbose: true }).some((other) => {
    if (other.lan === move.lan) return false;
    before.move(other);
    const keeps = !offersPiece(before, other, min);
    before.undo();
    return keeps;
  });
  sacrifices.set(key, result);
  return result;
}

/** Losses in expected points (0-100) from which a move is an inaccuracy, a mistake and a blunder: Chess.com's 0.05, 0.10, 0.20. */
const INACCURACY = 5;
const MISTAKE = 10;
const BLUNDER = 20;
/** Chess.com splits positions into winning, equal and losing; how much advantage that takes depends on the rating. */
const WINNING = 75;
const LOSING = 25;
/** Above this the game is already decided, so no single move is special. */
const DECIDED = 93;
/** Longer mates come and go with the search depth, so missing or allowing one says little. */
const SHORT_MATE = 5;
const DEFAULT_RATING = 1500;

/**
 * Expected points for White, 0 to 100, for a player of `rating`: strong players turn an advantage into a win more often,
 * so their curve is steeper. At 1500 it is the Lichess curve; the slope doubles every 1000 points.
 * shortcut: Chess.com's own curve is not public, this is an approximation; refit it if real data shows up.
 */
export function expectedPoints(score: Score, rating: number | null = DEFAULT_RATING): number {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
  const cp = score.cp ?? 0;
  if (Math.abs(cp) >= 10_000) return cp > 0 ? 100 : 0;
  const clamped = Math.max(-1000, Math.min(1000, cp));
  const elo = Math.max(400, Math.min(2800, rating ?? DEFAULT_RATING));
  return 100 / (1 + Math.exp(-0.00368208 * 2 ** ((elo - 1500) / 1000) * clamped));
}

const category = (points: number) => (points >= WINNING ? 1 : points <= LOSING ? -1 : 0);

/** Gap to the second best move that makes the best one the only good move: smaller for new players. */
const onlyMoveGap = (rating: number) => Math.max(12, Math.min(18, 12 + (rating - 800) / 233));

/** The position with the other side to move, as if the opponent passed; null when that is not a legal position. */
function passed(chess: Chess): Chess | null {
  if (chess.inCheck()) return null;
  const fields = chess.fen().split(' ');
  fields[1] = fields[1] === 'w' ? 'b' : 'w';
  fields[3] = '-';
  try { return new Chess(fields.join(' ')); } catch { return null; }
}

/** True when the move threatens mate in one or forks: the moved piece hits two pieces it could win (the king counts). */
function isThreat(after: Chess, move: Move): boolean {
  const mover = move.color;
  const opponent = mover === 'w' ? 'b' : 'w';
  const pieces = after.board().flat().filter((piece) => piece !== null && piece.color === opponent) as Array<{ square: Square; type: string }>;
  const hits = pieces.filter(({ square, type }) => {
    // Hitting loose pawns is everyday play, not a trap.
    if (type === 'p' || !after.attackers(square, mover).includes(move.to)) return false;
    return type === 'k' || VALUES[type] > VALUES[move.piece] || after.attackers(square, opponent).length === 0;
  });
  if (hits.length >= 2) return true;
  const again = passed(after);
  return again !== null && again.moves({ verbose: true }).some((next) => {
    again.move(next);
    const mate = again.isCheckmate();
    again.undo();
    return mate;
  });
}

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

// Fitted on Chess.com's own accuracies of public games, analysed here with Stockfish 19 Lite at depth 16.
const ACCURACY_DECAY = 0.092;
const ACCURACY_MEAN_SHARE = 0.8;

/** Accuracy of one move from the win probability it lost. */
const moveAccuracy = (loss: number) => 100 * Math.exp(-ACCURACY_DECAY * loss);

/**
 * Accuracy of each side over the game, from rating-free losses: mostly the plain mean, plus a share of the harmonic
 * mean so a few blunders do not drown among many easy moves.
 */
function gameAccuracy(losses: number[], counted: boolean[]): Record<Color, number> {
  const of = (parity: number) => {
    const own = losses.filter((_, i) => i % 2 === parity && counted[i]).map(moveAccuracy);
    if (!own.length) return 100;
    const mean = own.reduce((sum, value) => sum + value, 0) / own.length;
    const harmonic = own.length / own.reduce((sum, value) => sum + 1 / Math.max(1, value), 0);
    return ACCURACY_MEAN_SHARE * mean + (1 - ACCURACY_MEAN_SHARE) * harmonic;
  };
  return { white: of(0), black: of(1) };
}

const SUSPICIOUS_ACCURACY = 97;
/** Short games and openings say nothing, so this many moves out of the book are needed. */
const MIN_OWN_MOVES = 10;

/**
 * Chess.com-style review. `results[i]` is the search of the position after ply i (index 0 is the start), `uci[i]` the
 * move that leads to results[i + 1]. Ratings change how much an evaluation is worth: missing ones count as 1500.
 */
export function reviewGame(uci: string[], results: SearchResult[], book: OpeningBook = {}, ratings: Partial<Record<Color, number | null>> = {}): Review {
  const classes: MoveClass[] = [];
  const losses: number[] = [];
  /** Losses without the rating: Chess.com's accuracy does not depend on it. */
  const plainLosses: number[] = [];
  const counted: boolean[] = [];
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const ownMoves = { white: 0, black: 0 };
  const chess = new Chess();
  let opening: string | null = null;
  let inBook = true;
  let previous: Move | null = null;

  uci.forEach((played, i) => {
    const color: Color = i % 2 === 0 ? 'white' : 'black';
    const rating = ratings[color] ?? DEFAULT_RATING;
    /** Expected points of a line for the mover; null when the engine gave no such line. */
    const chance = (index: number, line: number): number | null => {
      const score = results[index]?.lines[line]?.score;
      if (!score) return null;
      const points = expectedPoints(score, rating);
      return color === 'white' ? points : 100 - points;
    };
    /** The same for the best line, as if both players were rated 1500. */
    const plain = (index: number): number => {
      const score = results[index]?.lines[0]?.score;
      const points = score ? winPercent(score) : 50;
      return color === 'white' ? points : 100 - points;
    };
    const before = chance(i, 0) ?? 50;
    const after = chance(i + 1, 0) ?? 50;
    const secondBest = chance(i, 1);
    const scoreBefore = results[i]?.lines[0]?.score ?? {};
    const scoreAfter = results[i + 1]?.lines[0]?.score ?? {};

    const forced = chess.moves().length === 1;
    // Taking a piece left hanging is right but obvious.
    const freePiece = exchangeGain(chess, played.slice(2, 4) as Square) >= SACRIFICE;
    const best = results[i]?.best;
    const move = chess.move({ from: played.slice(0, 2), to: played.slice(2, 4), promotion: played[4] });
    const mates = chess.isCheckmate();
    const isBest = best === played || mates;
    // The engine's own choice costs nothing: a lower score after it only means the deeper search saw more.
    const loss = isBest || forced ? 0 : Math.max(0, before - after, mateLoss(scoreBefore, scoreAfter, color));
    const name = book[chess.fen().split(' ').slice(0, 2).join(' ')];
    inBook = inBook && name !== undefined;
    if (inBook && name) opening = name;

    const recaptures = Boolean(move.captured && previous?.captured && previous.to === move.to);
    const opponentErred = i > 0 && losses[i - 1] >= MISTAKE;
    const allowsMate = (scoreAfter.mate ?? 0) * (color === 'white' ? 1 : -1) < 0;
    const hadMate = (scoreBefore.mate ?? 0) * (color === 'white' ? 1 : -1) > 0;
    // What the mover had without this move.
    const alternative = (isBest ? secondBest : before) ?? 0;
    // New players get a looser idea of a sacrifice.
    const sacrificeMin = rating < 1200 ? 1 : SACRIFICE;
    const gap = secondBest === null ? 0 : before - secondBest;
    const critical = secondBest !== null && secondBest < DECIDED
      && ((category(before) > category(secondBest) && gap >= MISTAKE) || (before > LOSING && gap >= onlyMoveGap(rating)));

    let value: MoveClass;
    if (forced) value = 'forced';
    // The book also holds famous traps: losing to one is still a blunder.
    else if (inBook && loss < BLUNDER) value = 'book';
    else if (loss < 2 && after >= 40 && alternative < DECIDED && isSacrifice(chess, move, sacrificeMin)) value = 'brilliant';
    else if (isBest && !mates && !recaptures && !freePiece && critical) value = 'great';
    else if (isBest) value = 'best';
    // A won position the opponent's slip (or a mate) handed over went unused, without falling into a lost one.
    else if (loss >= MISTAKE && !allowsMate && (opponentErred || hadMate) && before >= WINNING && after < WINNING && after > LOSING) value = 'miss';
    else if (loss >= BLUNDER) value = 'blunder';
    else if (loss >= MISTAKE) value = 'mistake';
    else if (loss >= 2 && isTricky(chess, move, best, recaptures, sacrificeMin)) value = 'tricky';
    else if (loss >= INACCURACY) value = 'inaccuracy';
    else if (loss >= 2) value = 'good';
    else value = 'excellent';

    classes.push(value);
    losses.push(loss);
    plainLosses.push(isBest || forced ? 0 : Math.max(0, plain(i) - plain(i + 1), mateLoss(scoreBefore, scoreAfter, color)));
    counted.push(!forced);
    if (!forced) counts[color][value] += 1;
    if (!inBook && !forced) ownMoves[color] += 1;
    previous = move;
  });

  // shortcut: Chess.com's CAPS2 is not public; this curve is fitted on ~300 of its games (error ~5 points), refit if the engine or depth defaults change.
  const accuracy = gameAccuracy(plainLosses, counted);
  const isSuspicious = (color: Color) => accuracy[color] >= SUSPICIOUS_ACCURACY && ownMoves[color] >= MIN_OWN_MOVES;
  return {
    classes, losses, counts, accuracy, opening,
    suspicious: { white: isSuspicious('white'), black: isSuspicious('black') },
  };
}

/**
 * Chess.com's "tricky": a good move or inaccuracy that sets a trap (a sacrifice, a fork, a mate threat) while the engine's
 * best move is not that kind of move. Retreats and recaptures never are.
 * shortcut: "most players at your rating would not play it" is not modelled; it needs move statistics by rating.
 */
function isTricky(after: Chess, move: Move, best: string | null | undefined, recaptures: boolean, sacrificeMin: number): boolean {
  const backwards = (Number(move.to[1]) - Number(move.from[1])) * (move.color === 'w' ? 1 : -1) < 0;
  if (recaptures || (backwards && !move.captured)) return false;
  if (!isSacrifice(after, move, sacrificeMin) && !isThreat(after, move)) return false;
  if (!best) return true;
  const position = new Chess(move.before);
  // Shared analyses are only shape-checked on the server: an illegal engine move counts as none.
  let engine: Move;
  try { engine = position.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] }); } catch { return true; }
  return !isSacrifice(position, engine, sacrificeMin) && !isThreat(position, engine);
}
