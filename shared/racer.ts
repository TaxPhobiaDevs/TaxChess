import { hash, runBand } from './puzzles.js';

export const RACE_MS = 90_000;
export const COUNTDOWN_MS = 5_000;

/** The n-th puzzle of a race: every racer with the same seed gets the same band and row. */
export const racePick = (seed: string, step: number, rows: number) => ({ band: runBand('storm', step), index: hash(`${seed}:${step}`) % rows });

export interface RaceStart { seed: string; at: number }

/** What each racer shares through presence. `start` is the race their score belongs to. */
export interface Racer { key: string; name: string; score: number; joinedAt: number; start: RaceStart | null }

/** The oldest racer in the room starts races; ties broken by key so everyone agrees. */
export const raceHost = (racers: Racer[]) =>
  racers.reduce<Racer | undefined>((best, racer) => (!best || racer.joinedAt < best.joinedAt || (racer.joinedAt === best.joinedAt && racer.key < best.key) ? racer : best), undefined);

/** The newest race anyone in the room is in: survives the host leaving mid-race. */
export const currentRace = (racers: Racer[]) =>
  racers.reduce<RaceStart | null>((latest, { start }) => (start && (!latest || start.at > latest.at) ? start : latest), null);

export type RacePhase = 'lobby' | 'countdown' | 'racing' | 'over';

export function racePhase(race: RaceStart | null, now: number): RacePhase {
  if (!race) return 'lobby';
  if (now < race.at) return 'countdown';
  return now < race.at + RACE_MS ? 'racing' : 'over';
}

/** Racers in the current race by score; those still in an older one count 0. */
export const standings = (racers: Racer[], race: RaceStart | null) =>
  racers.map((racer) => ({ ...racer, score: race && racer.start?.seed === race.seed ? racer.score : 0 }))
    .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);

// Presence comes from other browsers: keep only well-formed values, and no start far in the future that would freeze the room.
export function toRacer(key: string, meta: Record<string, unknown>, now: number): Racer {
  const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  const start = meta.start as Record<string, unknown> | null | undefined;
  const at = num(start?.at);
  return {
    key,
    name: typeof meta.name === 'string' && meta.name.trim() ? meta.name.slice(0, 24) : 'Ospite',
    score: Math.max(0, Math.min(999, Math.floor(num(meta.score)))),
    // A missing join time sorts last, so it cannot take over as host.
    joinedAt: num(meta.joinedAt) || Number.MAX_SAFE_INTEGER,
    start: start && typeof start.seed === 'string' && at > 0 && at < now + COUNTDOWN_MS * 2 ? { seed: start.seed.slice(0, 16), at } : null,
  };
}
