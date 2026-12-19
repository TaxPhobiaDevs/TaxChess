export type Category = 'bullet' | 'blitz' | 'rapid' | 'classical';

export interface TimeControl {
  /** Initial time in seconds. */
  base: number;
  /** Increment in seconds. */
  inc: number;
}

/** Same thresholds as Lichess and chess.com: estimated duration = base + 40 * increment. */
export function categoryOf({ base, inc }: TimeControl): Category {
  const total = base + 40 * inc;
  if (total < 180) return 'bullet';
  if (total < 480) return 'blitz';
  if (total < 1500) return 'rapid';
  return 'classical';
}

export const CATEGORY_LABEL: Record<Category, string> = {
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rapid',
  classical: 'Classica',
};

export const PRESETS: Array<{ category: Category; items: TimeControl[] }> = [
  { category: 'bullet', items: [{ base: 60, inc: 0 }, { base: 60, inc: 1 }, { base: 120, inc: 1 }] },
  { category: 'blitz', items: [{ base: 180, inc: 0 }, { base: 180, inc: 2 }, { base: 300, inc: 0 }, { base: 300, inc: 3 }] },
  { category: 'rapid', items: [{ base: 600, inc: 0 }, { base: 600, inc: 3 }, { base: 600, inc: 5 }, { base: 900, inc: 10 }, { base: 1200, inc: 0 }] },
  { category: 'classical', items: [{ base: 1800, inc: 0 }, { base: 1800, inc: 20 }, { base: 3600, inc: 0 }] },
];

export function formatControl({ base, inc }: TimeControl): string {
  const minutes = base / 60;
  const head = Number.isInteger(minutes) ? String(minutes) : base < 60 ? `${base}s` : minutes.toFixed(1);
  return inc > 0 ? `${head}+${inc}` : head;
}

export const MAX_BASE_SECONDS = 3 * 3600;
export const MAX_INC_SECONDS = 180;

export function isValidControl({ base, inc }: TimeControl): boolean {
  return Number.isInteger(base) && Number.isInteger(inc) && base >= 15 && base <= MAX_BASE_SECONDS && inc >= 0 && inc <= MAX_INC_SECONDS;
}
