import { Chess } from 'chess.js';

/** A row of public/puzzles/<band>.json, as written by scripts/build-puzzles.mjs. */
export type PuzzleRow = [id: string, fen: string, moves: string, rating: number, themes: string];

export interface Puzzle {
  id: string;
  /** Position before the opponent's move: the first of `moves` is played by the site. */
  fen: string;
  moves: string[];
  rating: number;
  themes: string[];
  band: number;
}

export const BAND_MIN = 400;
export const BAND_MAX = 2800;

export const toPuzzle = ([id, fen, moves, rating, themes]: PuzzleRow, band: number): Puzzle =>
  ({ id, fen, moves: moves.split(' '), rating, themes: themes ? themes.split(' ') : [], band });

export const bandOf = (rating: number) => Math.min(BAND_MAX, Math.max(BAND_MIN, Math.floor(rating / 100) * 100));
export const isBand = (band: number) => Number.isInteger(band) && band % 100 === 0 && band >= BAND_MIN && band <= BAND_MAX;

/** Modes saved one puzzle at a time. Storm and Streak only save the final score. */
export type AttemptMode = 'puzzle' | 'hard' | 'daily' | 'review';
export type RunMode = 'storm' | 'streak';
/** Modes whose first attempt on a puzzle changes the puzzle rating. */
export const RATED_MODES: readonly AttemptMode[] = ['puzzle', 'hard', 'daily'];

/** The opponent in the rating update: the puzzle, with the certainty Lichess gives a well-played puzzle. */
export const puzzleOpponent = (rating: number) => ({ rating, rd: 75, vol: 0.06, games: 0 });

export type Verdict = 'correct' | 'solved' | 'wrong';

/**
 * Judges the player's move at `step` (an odd index of `moves`, after the opponent's first move).
 * Any move that mates also solves the puzzle, as on Lichess.
 */
export function judgeMove(puzzle: Pick<Puzzle, 'fen' | 'moves'>, step: number, played: string): Verdict {
  const chess = new Chess(puzzle.fen);
  for (const uci of puzzle.moves.slice(0, step)) chess.move(fromUci(uci));
  const expected = puzzle.moves[step];
  if (played === expected) return step + 1 >= puzzle.moves.length ? 'solved' : 'correct';
  try {
    chess.move(fromUci(played));
  } catch {
    return 'wrong';
  }
  return chess.isCheckmate() ? 'solved' : 'wrong';
}

export const fromUci = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

// ---------- Daily puzzle ----------

/** Today's date in Italy, as YYYY-MM-DD: the daily puzzle changes at midnight there. */
export const romeDate = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** The same puzzle for everyone on a given day: a middle band and a position in it, both from the date. */
export function dailyRef(date: string, bands: Record<string, number>) {
  const h = hash(`daily:${date}`);
  const middle = Object.keys(bands).map(Number).filter((band) => band >= 1200 && band <= 1900 && bands[band] > 0).sort((a, b) => a - b);
  const band = middle[h % middle.length];
  return { band, index: Math.floor(h / middle.length) % bands[band] };
}

/** Days in a row up to today (or up to yesterday, if today is not solved yet) with the daily puzzle solved. */
export function dailyStreak(solvedDates: string[], today: string) {
  const days = new Set(solvedDates);
  let cursor = days.has(today) ? today : previousDay(today);
  let streak = 0;
  while (days.has(cursor)) { streak += 1; cursor = previousDay(cursor); }
  return streak;
}

const previousDay = (date: string) => new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------- Storm and Streak ----------

export const STORM_MS = 180_000;
export const STORM_PENALTY_MS = 10_000;
export const STORM_BONUS_MS = 5_000;
export const STORM_COMBO = 5;
/** Highest scores the server accepts: far above the best human runs, below what a script would send. */
export const MAX_SCORE: Record<RunMode, number> = { storm: 200, streak: 400 };

export interface StormState { endsAt: number; score: number; combo: number; errors: number; best: number }

export const startStorm = (now: number): StormState => ({ endsAt: now + STORM_MS, score: 0, combo: 0, errors: 0, best: 0 });

/** Every STORM_COMBO puzzles right in a row add time; an error takes time away and breaks the combo. */
export function stormAnswer(state: StormState, solved: boolean): StormState {
  if (!solved) return { ...state, endsAt: state.endsAt - STORM_PENALTY_MS, combo: 0, errors: state.errors + 1 };
  const combo = state.combo + 1;
  return { ...state, score: state.score + 1, combo, best: Math.max(state.best, combo), endsAt: state.endsAt + (combo % STORM_COMBO === 0 ? STORM_BONUS_MS : 0) };
}

/** Difficulty of the n-th puzzle (from 0): Storm climbs fast, Streak slowly, both from easy puzzles. */
export const runBand = (mode: RunMode, step: number) =>
  bandOf(mode === 'storm' ? 800 + Math.floor(step / 3) * 100 : 800 + Math.floor(step / 2) * 50);

// ---------- Statistics ----------

export interface AttemptRow { puzzle_id: string; rating: number; themes: string[]; solved: boolean; mode: AttemptMode; created_at: string }

export interface PuzzleStats {
  total: number;
  solved: number;
  themes: Array<{ theme: string; total: number; solved: number }>;
  /** Puzzles failed and not solved since, newest first. */
  review: Array<{ id: string; rating: number }>;
}

/** Sums up a player's attempts, given newest first. */
export function puzzleStats(attempts: AttemptRow[], minPerTheme = 5): PuzzleStats {
  const themes = new Map<string, { total: number; solved: number }>();
  const settled = new Set<string>();
  const review: PuzzleStats['review'] = [];
  let solved = 0;
  for (const attempt of attempts) {
    if (attempt.solved) solved += 1;
    for (const theme of attempt.themes) {
      const entry = themes.get(theme) ?? { total: 0, solved: 0 };
      entry.total += 1;
      if (attempt.solved) entry.solved += 1;
      themes.set(theme, entry);
    }
    // The newest attempt on a puzzle decides whether it still needs a review.
    if (settled.has(attempt.puzzle_id)) continue;
    settled.add(attempt.puzzle_id);
    if (!attempt.solved) review.push({ id: attempt.puzzle_id, rating: attempt.rating });
  }
  return {
    total: attempts.length,
    solved,
    themes: [...themes].filter(([, entry]) => entry.total >= minPerTheme).map(([theme, entry]) => ({ theme, ...entry }))
      .sort((a, b) => b.total - a.total),
    review,
  };
}

/** Italian names of the themes; the others are shown as Lichess names them. */
export const THEME_NAMES: Record<string, string> = {
  endgame: 'Finale', middlegame: 'Mediogioco', opening: 'Apertura', crushing: 'Vantaggio decisivo', advantage: 'Vantaggio',
  mate: 'Scacco matto', mateIn1: 'Matto in 1', mateIn2: 'Matto in 2', mateIn3: 'Matto in 3', mateIn4: 'Matto in 4', mateIn5: 'Matto in 5+',
  sacrifice: 'Sacrificio', fork: 'Forchetta', pin: 'Inchiodatura', skewer: 'Infilata', discoveredAttack: 'Attacco di scoperta',
  discoveredCheck: 'Scacco di scoperta', doubleCheck: 'Scacco doppio', deflection: 'Deviazione', attraction: 'Attrazione',
  clearance: 'Sgombero', interference: 'Interferenza', intermezzo: 'Mossa intermedia', quietMove: 'Mossa tranquilla',
  defensiveMove: 'Mossa difensiva', zugzwang: 'Zugzwang', trappedPiece: 'Pezzo intrappolato', hangingPiece: 'Pezzo indifeso',
  capturingDefender: 'Elimina il difensore', xRayAttack: 'Attacco a raggi X', kingsideAttack: 'Attacco sul lato di re',
  queensideAttack: 'Attacco sul lato di donna', exposedKing: 'Re esposto', advancedPawn: 'Pedone avanzato', promotion: 'Promozione',
  underPromotion: 'Sottopromozione', backRankMate: "Matto sull'ultima traversa", smotheredMate: 'Matto affogato',
  rookEndgame: 'Finale di torri', pawnEndgame: 'Finale di pedoni', bishopEndgame: 'Finale di alfieri', knightEndgame: 'Finale di cavalli',
  queenEndgame: 'Finale di donne', queenRookEndgame: 'Finale di donna e torre', attackingF2F7: 'Attacco a f2/f7',
  enPassant: 'En passant', castling: 'Arrocco',
};

export const themeName = (theme: string) => THEME_NAMES[theme] ?? theme.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
