import { describe, expect, it } from 'vitest';
import { chesscomRatings, nextLevel, puzzleStart } from './chesscom';

describe('chesscomRatings', () => {
  it('maps the Chess.com stats, rapid also for classical, and skips what is missing or broken', () => {
    const ratings = chesscomRatings({
      chess_rapid: { last: { rating: 1620, rd: 45 }, record: { win: 10, loss: 5, draw: 1 } },
      chess_blitz: { last: { rating: Number.NaN } },
      chess_bullet: {},
    });
    expect(ratings.rapid).toEqual({ rating: 1620, rd: 45, vol: 0.06, games: 16 });
    expect(ratings.classical).toEqual(ratings.rapid);
    expect(ratings.blitz).toBeUndefined();
    expect(ratings.bullet).toBeUndefined();
  });

  it('picks the puzzle start from rapid, then blitz, then bullet', () => {
    expect(puzzleStart(chesscomRatings({ chess_blitz: { last: { rating: 1400.4 } }, chess_bullet: { last: { rating: 1200 } } }))).toBe(1400);
    expect(puzzleStart({})).toBeNull();
    expect(puzzleStart(undefined)).toBeNull();
  });
});

describe('nextLevel', () => {
  it('goes up when solved, down when missed, and stays in range', () => {
    expect(nextLevel(1500, 1500, true)).toBe(1532);
    expect(nextLevel(1500, 1500, false)).toBe(1468);
    expect(nextLevel(420, 420, false)).toBe(400);
    expect(nextLevel(2990, 2990, true)).toBe(3000);
  });
});

it('rotto apposta', () => { expect(1).toBe(2); });
