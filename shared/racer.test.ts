import { describe, expect, it } from 'vitest';
import { currentRace, racePhase, racePick, raceHost, RACE_MS, standings, toRacer, type Racer } from './racer';

const racer = (key: string, joinedAt: number, score = 0, start: Racer['start'] = null): Racer => ({ key, name: key, score, joinedAt, start });

describe('racer', () => {
  it('gives everyone the same puzzles from the same seed', () => {
    expect(racePick('abc', 4, 500)).toEqual(racePick('abc', 4, 500));
    expect(racePick('abc', 4, 500).index).toBeLessThan(500);
    expect(racePick('abc', 0, 500).band).toBeLessThanOrEqual(racePick('abc', 30, 500).band);
  });

  it('picks the oldest racer as host and the newest race', () => {
    const a = racer('a', 5, 0, { seed: 'old', at: 100 });
    const b = racer('b', 3, 0, { seed: 'new', at: 200 });
    expect(raceHost([a, b])?.key).toBe('b');
    expect(raceHost([racer('z', 1), racer('y', 1)])?.key).toBe('y');
    expect(currentRace([a, b, racer('c', 9)])?.seed).toBe('new');
    expect(currentRace([racer('c', 9)])).toBeNull();
  });

  it('moves through the phases', () => {
    const race = { seed: 's', at: 1000 };
    expect(racePhase(null, 0)).toBe('lobby');
    expect(racePhase(race, 999)).toBe('countdown');
    expect(racePhase(race, 1000)).toBe('racing');
    expect(racePhase(race, 1000 + RACE_MS)).toBe('over');
  });

  it('ranks only scores from the current race', () => {
    const race = { seed: 'now', at: 0 };
    const rows = standings([racer('a', 1, 9, { seed: 'before', at: -5 }), racer('b', 2, 3, race), racer('c', 0, 3, race)], race);
    expect(rows.map((row) => [row.key, row.score])).toEqual([['c', 3], ['b', 3], ['a', 0]]);
  });

  it('keeps hostile presence from breaking the room', () => {
    const hostile = { toString: 1, valueOf: 1 } as unknown;
    const racer = toRacer('x', { name: hostile, score: hostile, joinedAt: hostile, start: { seed: hostile, at: hostile } }, 1000);
    expect(racer).toEqual({ key: 'x', name: 'Ospite', score: 0, joinedAt: Number.MAX_SAFE_INTEGER, start: null });
    expect(toRacer('y', { name: 'Ada', score: 3.7, joinedAt: 5, start: { seed: 'abc', at: 999_999 } }, 1000).start).toBeNull();
    expect(toRacer('y', { name: 'Ada', score: 3.7, joinedAt: 5, start: { seed: 'abc', at: 2000 } }, 1000)).toMatchObject({ score: 3, start: { seed: 'abc', at: 2000 } });
  });
});
