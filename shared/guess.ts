// Data and scoring of the "indovina" minigames. Files in public/minigames/, built by scripts/build-minigames.mjs.

/** A real Lichess game: ratings, result ("1-0"), time control ("300+0") and moves in SAN, space separated. */
export type GameRow = [white: number, black: number, result: string, timeControl: string, san: string];
/** A position with the engine eval Lichess stored for it: pawns from White's view, or "#3" / "#-3" for mate. */
export type EvalRow = [fen: string, score: string, white: number, black: number];
export type OpeningRow = [name: string, san: string];

/** 100 points for the exact rating, none from 500 off. */
export const eloPoints = (guess: number, actual: number) => Math.max(0, Math.round(100 - Math.abs(guess - actual) / 5));

export const EVAL_LIMIT = 10;
/** Eval in pawns from White's view; mates count as the limit. */
export function evalPawns(score: string) {
  if (score.startsWith('#')) return score.includes('-') ? -EVAL_LIMIT : EVAL_LIMIT;
  return Math.max(-EVAL_LIMIT, Math.min(EVAL_LIMIT, Number(score)));
}
/** 100 points for the exact eval, none from 4 pawns off. */
export const evalPoints = (guess: number, actual: number) => Math.max(0, Math.round(100 - Math.abs(guess - actual) * 25));

export type Hint = 'right' | 'present' | 'absent';
/** Wordle rules on moves: right place, in the line elsewhere, or not in it (each target move counted once). */
export function chessleHints(guess: string[], target: string[]): Hint[] {
  const hints: Hint[] = guess.map((move, index) => (move === target[index] ? 'right' : 'absent'));
  const left = new Map<string, number>();
  target.forEach((move, index) => { if (hints[index] !== 'right') left.set(move, (left.get(move) ?? 0) + 1); });
  guess.forEach((move, index) => {
    const count = left.get(move) ?? 0;
    if (hints[index] === 'right' || !count) return;
    hints[index] = 'present';
    left.set(move, count - 1);
  });
  return hints;
}

/** The family of an opening: "Sicilian Defense" for "Sicilian Defense: Najdorf Variation". */
export const openingFamily = (name: string) => name.split(':')[0];
