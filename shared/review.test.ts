import { describe, expect, it } from 'vitest';
import { reviewGame, winPercent } from '../src/chess/review.js';
import type { SearchResult } from '../src/chess/engine.js';

const result = (cp: number, best: string | null = null): SearchResult => ({ best, lines: [{ multipv: 1, depth: 10, score: { cp }, pv: [] }] });

describe('review', () => {
  it('maps equal positions to 50%', () => {
    expect(winPercent({ cp: 0 })).toBeCloseTo(50, 5);
    expect(winPercent({ mate: 3 })).toBeGreaterThan(99);
    expect(winPercent({ mate: -3 })).toBeLessThan(1);
  });
  it('flags a blunder by White and credits Black\'s best reply', () => {
    // White plays f2f3?? dropping from +0.3 to -4, Black then plays the engine move.
    const review = reviewGame(['f2f3', 'e7e5'], [result(30, 'e2e4'), result(-400, 'e7e5'), result(-410)]);
    expect(review.classes).toEqual(['blunder', 'best']);
    expect(review.accuracy.white).toBeLessThan(review.accuracy.black);
  });
  it('does not punish a move that keeps the evaluation', () => {
    const review = reviewGame(['e2e4'], [result(30, 'd2d4'), result(28)]);
    expect(review.classes).toEqual(['excellent']);
  });
});
