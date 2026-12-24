import { api } from '@/lib/api';
import { puzzleStart } from '@shared/chesscom';
import type { Profile } from '@shared/types';
import { bandOf, toPuzzle, type AttemptMode, type Puzzle, type PuzzleRow, type PuzzleStats, type RunMode } from '@shared/puzzles';

// Each band file is ~200 KB: loaded once per visit, then kept in memory.
const bands = new Map<number, Promise<PuzzleRow[]>>();

export function loadBand(band: number) {
  if (!bands.has(band)) {
    const loading = fetch(`/puzzles/${band}.json`).then((response) => {
      if (!response.ok) throw new Error('Puzzle non disponibili, riprova.');
      return response.json() as Promise<PuzzleRow[]>;
    });
    loading.catch(() => bands.delete(band));
    bands.set(band, loading);
  }
  return bands.get(band)!;
}

const SEEN_KEY = 'taxchess.puzzles.seen';
const SEEN_MAX = 3000;

function seen(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function markSeen(id: string) {
  const list = seen().filter((item) => item !== id);
  list.push(id);
  localStorage.setItem(SEEN_KEY, JSON.stringify(list.slice(-SEEN_MAX)));
}

/** A puzzle near `rating` not shown on this device lately (or any, once a band is used up). */
export async function pickPuzzle(rating: number, skip: Set<string> = new Set()): Promise<Puzzle> {
  const band = bandOf(rating);
  const rows = await loadBand(band);
  const done = new Set(seen());
  const start = Math.floor(Math.random() * rows.length);
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[(start + i) % rows.length];
    if (!done.has(row[0]) && !skip.has(row[0])) return toPuzzle(row, band);
  }
  return toPuzzle(rows[start], band);
}

/** A puzzle by id: its band comes from its rating, as the files are split by rating. */
export async function puzzleById(id: string, rating: number): Promise<Puzzle | null> {
  const band = bandOf(rating);
  const row = (await loadBand(band)).find((item) => item[0] === id);
  return row ? toPuzzle(row, band) : null;
}

// The puzzle level lives only in this tab: it starts from the Chess.com rating and follows the session.
const LEVEL_KEY = 'taxchess.puzzles.level';

/** The level saved in this tab, if a puzzle was already played here. */
export function savedLevel(): number | null {
  const saved = Number(sessionStorage.getItem(LEVEL_KEY));
  return Number.isFinite(saved) && saved >= 400 ? saved : null;
}

export const sessionLevel = (profile: Profile | null) => savedLevel() ?? puzzleStart(profile?.ratings) ?? 1500;

export const setSessionLevel = (level: number) => sessionStorage.setItem(LEVEL_KEY, String(level));

let saveWarned = false;

/** Saves an attempt for stats and review. A failure is told once per visit, as puzzles go on working without it. */
export function saveAttempt(puzzle: Puzzle, mode: AttemptMode, solved: boolean, warn: (message: string) => void) {
  api<{ ok: true }>('puzzles/attempt', { body: { id: puzzle.id, band: puzzle.band, mode, solved } }).catch((error: Error) => {
    if (saveWarned) return;
    saveWarned = true;
    warn(`I risultati non vengono salvati per ora: ${error.message}`);
  });
}

export const saveRun = (mode: RunMode, score: number) => api<{ ok: true }>('puzzles/run', { body: { mode, score } });

export interface MyPuzzles {
  stats: PuzzleStats;
  records: Record<RunMode, number | null>;
  daily: { streak: number; solvedToday: boolean; triedToday: boolean };
}

export const fetchMine = () => api<MyPuzzles>('puzzles/me');

export const fetchDaily = () => api<{ date: string; puzzle: Puzzle }>('puzzles/daily', { auth: false });

export type Board = 'storm' | 'streak';
export type Period = 'day' | 'week' | 'all';
export interface LeaderRow { user_id: string; username: string; avatar_url: string | null; score: number }

export const fetchLeaderboard = (board: Board, period: Period) =>
  api<{ rows: LeaderRow[] }>(`puzzles/leaderboard?board=${board}&period=${period}`, { auth: false });
