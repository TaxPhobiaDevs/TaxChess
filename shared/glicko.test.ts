import { describe, expect, it } from 'vitest';
import { glickoUpdate } from './glicko.js';

describe('glicko-2', () => {
  it('rewards a win and shrinks the deviation', () => {
    let p = { rating: 1500, rd: 200, vol: 0.06, games: 0 };
    p = glickoUpdate(p, { rating: 1400, rd: 30, vol: 0.06, games: 0 }, 1);
    expect(p.rating).toBeGreaterThan(1500);
    expect(p.rd).toBeLessThan(200);
    expect(p.games).toBe(1);
  });
  it('moves winner up and loser down by a similar amount between equals', () => {
    const a = { rating: 1500, rd: 350, vol: 0.06, games: 0 };
    const w = glickoUpdate(a, a, 1);
    const l = glickoUpdate(a, a, 0);
    expect(w.rating - 1500).toBeCloseTo(1500 - l.rating, 3);
    expect(w.rating).toBeGreaterThan(1600);
  });
  it('leaves equals unchanged on a draw', () => {
    const a = { rating: 1500, rd: 100, vol: 0.06, games: 5 };
    expect(glickoUpdate(a, a, 0.5).rating).toBeCloseTo(1500, 3);
  });
});
