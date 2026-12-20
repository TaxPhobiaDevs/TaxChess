export type Color = 'white' | 'black';

export interface ClockState {
  whiteMs: number;
  blackMs: number;
  /** Server timestamp (ms since epoch) when the side to move started thinking, or null if the clock is not running. */
  turnStartedAt: number | null;
  turn: Color;
  incrementMs: number;
}

/** Plies played before the clock starts: it starts for both sides as soon as White makes the first move. */
export const CLOCK_START_PLY = 1;

/** Plies during which either side can still abort, or idle into an abort, instead of losing. */
export const ABORT_PLY = 2;

/** Idle limit before the first two moves, after which the game is aborted. */
export const FIRST_MOVE_TIMEOUT_MS = 60_000;

export function remainingMs(state: ClockState, color: Color, now: number): number {
  const stored = color === 'white' ? state.whiteMs : state.blackMs;
  if (state.turnStartedAt === null || state.turn !== color) return stored;
  return Math.max(0, stored - (now - state.turnStartedAt));
}

export type MoveClockResult =
  | { ok: true; whiteMs: number; blackMs: number; turnStartedAt: number | null }
  | { ok: false; flagged: Color };

/**
 * Applies the clock rules for a move made at `now` by `mover`.
 * `plyBefore` is the number of plies played before this move.
 * The increment is added only once the clock is running.
 */
export function applyMoveToClock(state: ClockState, mover: Color, plyBefore: number, now: number): MoveClockResult {
  const running = plyBefore >= CLOCK_START_PLY;
  let white = state.whiteMs;
  let black = state.blackMs;
  if (running && state.turnStartedAt !== null) {
    const left = (mover === 'white' ? white : black) - (now - state.turnStartedAt);
    if (left <= 0) return { ok: false, flagged: mover };
    const next = left + state.incrementMs;
    if (mover === 'white') white = next; else black = next;
  }
  return { ok: true, whiteMs: Math.round(white), blackMs: Math.round(black), turnStartedAt: now };
}

/** Returns the colour whose flag has fallen at `now`, if any. */
export function fallenFlag(state: ClockState, ply: number, now: number): Color | null {
  if (ply < CLOCK_START_PLY || state.turnStartedAt === null) return null;
  return remainingMs(state, state.turn, now) <= 0 ? state.turn : null;
}

/** True if the side to move has not moved within the abort window before the clock starts. */
export function firstMoveExpired(state: ClockState, ply: number, now: number): boolean {
  return ply < ABORT_PLY && state.turnStartedAt !== null && now - state.turnStartedAt >= FIRST_MOVE_TIMEOUT_MS;
}
