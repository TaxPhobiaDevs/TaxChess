import { describe, expect, it } from 'vitest';
import { applyMoveToClock, fallenFlag, firstMoveExpired, remainingMs, type ClockState } from './clock.js';

const base = (over: Partial<ClockState> = {}): ClockState => ({
  whiteMs: 60_000, blackMs: 60_000, turnStartedAt: 1_000, turn: 'white', incrementMs: 2_000, ...over,
});

describe('clock', () => {
  it('does not charge time or add increment before the clock starts', () => {
    const result = applyMoveToClock(base(), 'white', 0, 9_000);
    expect(result).toMatchObject({ ok: true, whiteMs: 60_000, blackMs: 60_000 });
  });
  it('charges elapsed time and adds the increment once running', () => {
    const result = applyMoveToClock(base(), 'white', 2, 6_000);
    expect(result).toMatchObject({ ok: true, whiteMs: 57_000, blackMs: 60_000, turnStartedAt: 6_000 });
  });
  it("starts Black's clock as soon as White has moved", () => {
    const result = applyMoveToClock(base({ turn: 'black' }), 'black', 1, 6_000);
    expect(result).toMatchObject({ ok: true, whiteMs: 60_000, blackMs: 57_000 });
  });
  it('keeps charging Black on later moves', () => {
    const result = applyMoveToClock(base({ turn: 'black' }), 'black', 3, 6_000);
    expect(result).toMatchObject({ ok: true, whiteMs: 60_000, blackMs: 57_000 });
  });
  it('flags a mover who ran out of time, even if the move arrives late', () => {
    expect(applyMoveToClock(base({ whiteMs: 3_000 }), 'white', 4, 4_000)).toEqual({ ok: false, flagged: 'white' });
  });
  it('shows only the running side as ticking', () => {
    const state = base();
    expect(remainingMs(state, 'white', 11_000)).toBe(50_000);
    expect(remainingMs(state, 'black', 11_000)).toBe(60_000);
  });
  it('never reports negative time', () => {
    expect(remainingMs(base({ whiteMs: 500 }), 'white', 99_000)).toBe(0);
  });
  it('detects a fallen flag only after the clock started', () => {
    const state = base({ whiteMs: 1_000 });
    expect(fallenFlag(state, 0, 50_000)).toBeNull();
    expect(fallenFlag(state, 1, 50_000)).toBe('white');
    expect(fallenFlag(state, 2, 1_500)).toBeNull();
  });
  it('expires the first move window after 60 seconds', () => {
    expect(firstMoveExpired(base(), 0, 60_999)).toBe(false);
    expect(firstMoveExpired(base(), 0, 61_000)).toBe(true);
    expect(firstMoveExpired(base({ turn: 'black' }), 1, 61_000)).toBe(true);
    expect(firstMoveExpired(base(), 2, 99_000)).toBe(false);
  });
});
