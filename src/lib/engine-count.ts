import type { EngineKind } from '@shared/analysis';

// It depends on the processor and the memory, so it stays on this device instead of following the account.
const KEY = 'taxchess.engine-count';

const CORES = navigator.hardwareConcurrency || 2;
/** One engine per processor thread: more would only take turns. */
export const MAX_ENGINES = Math.min(16, CORES);

/** The viewer's choice, or 0 to let the site decide. */
export function readEngineCount(): number {
  return Math.min(MAX_ENGINES, Math.max(0, Math.round(Number(localStorage.getItem(KEY))) || 0));
}

export function saveEngineCount(count: number) {
  localStorage.setItem(KEY, String(count));
}

/** Full takes three times the memory and gains little from more engines; phones have less memory to spare. */
export function automaticEngineCount(kind: EngineKind): number {
  const phone = window.matchMedia('(pointer: coarse)').matches;
  const most = kind === 'full' ? (phone ? 1 : 2) : phone ? 2 : 8;
  return Math.max(1, Math.min(most, Math.round(CORES * 2 / 3)));
}

export const engineCount = (kind: EngineKind) => readEngineCount() || automaticEngineCount(kind);
