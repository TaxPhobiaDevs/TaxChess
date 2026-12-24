import type { Rating } from './glicko.js';
import type { Category } from './time-controls.js';

/** Chess.com usernames: letters, digits, `_` and `-`, 3 to 25 long. */
export const CHESSCOM_USERNAME = /^[A-Za-z0-9_-]{3,25}$/;

interface Side { last?: { rating?: number; rd?: number }; record?: { win?: number; loss?: number; draw?: number } }
export type ChesscomStats = Partial<Record<'chess_bullet' | 'chess_blitz' | 'chess_rapid' | 'chess_daily', Side>>;

// Chess.com has no live classical: rapid is the closest.
const SOURCE: Record<Category, keyof ChesscomStats> = { bullet: 'chess_bullet', blitz: 'chess_blitz', rapid: 'chess_rapid', classical: 'chess_rapid' };

/** The `/pub/player/{name}/stats` answer as site ratings, one per category the player has played. */
export function chesscomRatings(stats: ChesscomStats): Partial<Record<Category, Rating>> {
  const ratings: Partial<Record<Category, Rating>> = {};
  for (const [category, key] of Object.entries(SOURCE) as Array<[Category, keyof ChesscomStats]>) {
    const side = stats[key];
    const value = side?.last?.rating;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const record = side?.record ?? {};
    const games = [record.win, record.loss, record.draw].reduce<number>((sum, part) => sum + (typeof part === 'number' ? part : 0), 0);
    ratings[category] = { rating: value, rd: typeof side?.last?.rd === 'number' ? side.last.rd : 60, vol: 0.06, games };
  }
  return ratings;
}

/** The rating puzzles start from: rapid, else blitz, else bullet. */
export function puzzleStart(ratings: Partial<Record<Category, Rating>> | undefined): number | null {
  const found = ratings?.rapid ?? ratings?.blitz ?? ratings?.bullet;
  return found ? Math.round(found.rating) : null;
}

/** The difficulty after one puzzle: up when solved, down when missed, as an Elo step against the puzzle. */
export function nextLevel(level: number, puzzleRating: number, solved: boolean): number {
  const expected = 1 / (1 + 10 ** ((puzzleRating - level) / 400));
  return Math.round(Math.max(400, Math.min(3000, level + 64 * ((solved ? 1 : 0) - expected))));
}
