import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bandOf, dailyRef, dailyStreak, isBand, judgeMove, puzzleStats, romeDate, runBand, startStorm, stormAnswer,
  STORM_MS, toPuzzle, type AttemptRow, type PuzzleRow,
} from './puzzles.js';

// Black plays a7a6, then the back rank mate: Re8# is the answer, Rb8# mates too.
const backRank = { fen: '6k1/p4ppp/8/8/8/8/5PPP/1R2R1K1 b - - 0 1', moves: ['a7a6', 'e1e8'] };

describe('judgeMove', () => {
  it('accepts the solution and any other mate on the last move', () => {
    expect(judgeMove(backRank, 1, 'e1e8')).toBe('solved');
    expect(judgeMove(backRank, 1, 'b1b8')).toBe('solved');
    expect(judgeMove(backRank, 1, 'b1b7')).toBe('wrong');
    expect(judgeMove(backRank, 1, 'b1b9')).toBe('wrong');
  });

  it('walks a real puzzle move by move', () => {
    const rows = JSON.parse(readFileSync(new URL('../public/puzzles/1500.json', import.meta.url), 'utf8')) as PuzzleRow[];
    const puzzle = toPuzzle(rows.find((row) => row[2].split(' ').length === 4)!, 1500);
    expect(judgeMove(puzzle, 1, puzzle.moves[1])).toBe('correct');
    expect(judgeMove(puzzle, 3, puzzle.moves[3])).toBe('solved');
  });
});

describe('bands', () => {
  it('clamps ratings to the generated files', () => {
    expect(bandOf(150)).toBe(400);
    expect(bandOf(1549)).toBe(1500);
    expect(bandOf(3300)).toBe(2800);
    expect(isBand(1500)).toBe(true);
    expect(isBand(1550)).toBe(false);
    expect(isBand(3000)).toBe(false);
  });

  it('makes Storm climb faster than Streak', () => {
    expect(runBand('storm', 0)).toBe(800);
    expect(runBand('storm', 30)).toBe(1800);
    expect(runBand('streak', 30)).toBe(1500);
  });
});

describe('daily puzzle', () => {
  const bands = { 1100: 10, 1200: 10, 1500: 10, 1900: 10, 2000: 10 };
  it('is the same for a date and stays in the middle bands', () => {
    expect(dailyRef('2026-12-24', bands)).toEqual(dailyRef('2026-12-24', bands));
    for (let day = 1; day <= 28; day += 1) {
      const ref = dailyRef(`2026-02-${String(day).padStart(2, '0')}`, bands);
      expect([1200, 1500, 1900]).toContain(ref.band);
      expect(ref.index).toBeLessThan(10);
    }
  });

  it('changes at midnight in Rome', () => {
    expect(romeDate(new Date('2026-12-24T22:59:00Z'))).toBe('2026-12-24');
    expect(romeDate(new Date('2026-12-24T23:01:00Z'))).toBe('2026-12-25');
  });

  it('counts the streak of solved days', () => {
    expect(dailyStreak(['2026-12-24', '2026-12-23', '2026-12-22', '2026-12-20'], '2026-12-24')).toBe(3);
    expect(dailyStreak(['2026-12-23', '2026-12-22'], '2026-12-24')).toBe(2);
    expect(dailyStreak(['2026-12-21'], '2026-12-24')).toBe(0);
  });
});

describe('storm', () => {
  it('adds time every 5 in a row and takes it away on errors', () => {
    let state = startStorm(0);
    for (let i = 0; i < 5; i += 1) state = stormAnswer(state, true);
    expect(state.endsAt).toBe(STORM_MS + 5_000);
    state = stormAnswer(state, false);
    expect(state).toMatchObject({ score: 5, combo: 0, errors: 1, best: 5, endsAt: STORM_MS - 5_000 });
  });
});

describe('puzzleStats', () => {
  const row = (puzzle_id: string, solved: boolean, themes = ['fork']): AttemptRow =>
    ({ puzzle_id, rating: 1500, themes, solved, mode: 'puzzle', created_at: '2026-12-24T10:00:00Z' });

  it('lists failed puzzles not solved since, and groups themes', () => {
    // Newest first: "a" was failed then solved, "b" solved then failed.
    const stats = puzzleStats([row('a', true), row('b', false), row('a', false), row('b', true), row('c', false, ['pin'])], 2);
    expect(stats.review.map((item) => item.id)).toEqual(['b', 'c']);
    expect(stats).toMatchObject({ total: 5, solved: 2 });
    expect(stats.themes).toEqual([{ theme: 'fork', total: 4, solved: 2 }]);
  });
});
