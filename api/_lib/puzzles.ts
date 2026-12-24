import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { VercelRequest } from '@vercel/node';
import { z } from 'zod';
import { glickoUpdate, INITIAL_RATING, type Rating } from '../../shared/glicko.js';
import {
  dailyRef, dailyStreak, isBand, MAX_SCORE, puzzleOpponent, puzzleStats, RATED_MODES, romeDate, toPuzzle,
  type AttemptRow, type Puzzle, type PuzzleRow,
} from '../../shared/puzzles.js';
import type { Profile } from '../../shared/types.js';
import { db, requirePlayer } from './auth.js';
import { HttpError } from './http.js';

// vercel.json includes public/puzzles in the function, so the server reads the same files the site serves.
const folder = path.join(process.cwd(), 'public', 'puzzles');
const bands = new Map<number, Promise<PuzzleRow[]>>();

function band(value: number) {
  if (!bands.has(value)) {
    const loading = readFile(path.join(folder, `${value}.json`), 'utf8').then((text) => JSON.parse(text) as PuzzleRow[]);
    loading.catch(() => bands.delete(value));
    bands.set(value, loading);
  }
  return bands.get(value)!;
}

let index: Promise<{ version: string; bands: Record<string, number> }> | undefined;
const loadIndex = () => (index ??= readFile(path.join(folder, 'index.json'), 'utf8').then((text) => JSON.parse(text)));

/** The puzzle as the generated files describe it: its rating and themes never come from the client. */
async function findPuzzle(id: string, bandValue: number): Promise<Puzzle> {
  if (!isBand(bandValue)) throw new HttpError(400, 'Fascia non valida.', 'invalid_band');
  const row = (await band(bandValue)).find((item) => item[0] === id);
  if (!row) throw new HttpError(404, 'Puzzle non trovato.', 'puzzle_not_found');
  return toPuzzle(row, bandValue);
}

export async function dailyPuzzle(date = romeDate()) {
  const ref = dailyRef(date, (await loadIndex()).bands);
  return { date, puzzle: toPuzzle((await band(ref.band))[ref.index], ref.band) };
}

const puzzleRating = (profile: Profile): Rating => profile.ratings.puzzle ?? INITIAL_RATING;

async function recentCount(table: string, userId: string, seconds: number, extra?: { mode: string }) {
  let query = db().from(table).select('id', { count: 'exact', head: true }).eq('user_id', userId)
    .gte('created_at', new Date(Date.now() - seconds * 1000).toISOString());
  if (extra) query = query.eq('mode', extra.mode);
  const result = await query;
  if (result.error) throw result.error;
  return result.count ?? 0;
}

const attemptBody = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{3,10}$/),
  band: z.number().int(),
  mode: z.enum(['puzzle', 'hard', 'daily', 'review']),
  solved: z.boolean(),
});

// shortcut: the client says whether it solved the puzzle and the solutions are public files, so a cheater can lie; add server-issued puzzles and solve-time checks if the puzzle board gets abused.
// shortcut: two rated attempts finishing at the same instant both start from the same rating and one update is lost; rare at one puzzle every few seconds.
async function saveAttempt(me: Profile, body: z.infer<typeof attemptBody>) {
  // Far more than anyone can solve by hand: stops scripts, not players.
  if (await recentCount('chess_puzzle_attempts', me.user_id, 60) >= 30) throw new HttpError(429, 'Troppi puzzle in poco tempo, riprova tra un minuto.', 'rate_limited');
  const puzzle = await findPuzzle(body.id, body.band);
  if (body.mode === 'daily' && (await dailyPuzzle()).puzzle.id !== puzzle.id) throw new HttpError(400, 'Non è il puzzle di oggi.', 'not_daily');

  // Only the first attempt on a puzzle is rated: the unique index (user_id, puzzle_id) where rated makes a second one fail, also when two arrive together.
  const row = { user_id: me.user_id, puzzle_id: puzzle.id, rating: puzzle.rating, themes: puzzle.themes, solved: body.solved, mode: body.mode };
  let rated = RATED_MODES.includes(body.mode);
  let inserted = await db().from('chess_puzzle_attempts').insert({ ...row, rated });
  if (rated && inserted.error?.code === '23505') {
    rated = false;
    inserted = await db().from('chess_puzzle_attempts').insert({ ...row, rated });
  }
  if (inserted.error) throw inserted.error;

  const current = puzzleRating(me);
  if (!rated) return { rated, rating: current, delta: 0 };
  const next = glickoUpdate(current, puzzleOpponent(puzzle.rating), body.solved ? 1 : 0);
  // Only the puzzle key changes, so a game finishing at the same time keeps its own rating.
  const saved = await db().rpc('chess_set_puzzle_rating', { uid: me.user_id, value: next });
  if (saved.error) throw saved.error;
  return { rated, rating: next, delta: Math.round(next.rating) - Math.round(current.rating) };
}

const runBody = z.object({ mode: z.enum(['storm', 'streak']), score: z.number().int().min(0) });

// shortcut: the score comes from the client, only capped and rate limited; move to server-run sessions if the leaderboards get forged.
async function saveRun(me: Profile, body: z.infer<typeof runBody>) {
  if (body.score > MAX_SCORE[body.mode]) throw new HttpError(400, 'Punteggio non valido.', 'invalid_score');
  if (await recentCount('chess_puzzle_runs', me.user_id, 3600, { mode: body.mode }) >= 120) throw new HttpError(429, 'Troppe partite in poco tempo, riprova più tardi.', 'rate_limited');
  const inserted = await db().from('chess_puzzle_runs').insert({ user_id: me.user_id, mode: body.mode, score: body.score });
  if (inserted.error) throw inserted.error;
  return { ok: true };
}

async function myPuzzles(me: Profile) {
  // shortcut: statistics cover the newest 3000 attempts, enough for years of daily use; move to SQL if players go far beyond.
  // Pages of 1000, the most Supabase returns in one response.
  const rows: AttemptRow[] = [];
  for (let from = 0; from < 3000; from += 1000) {
    const page = await db().from('chess_puzzle_attempts').select('puzzle_id, rating, themes, solved, mode, created_at')
      .eq('user_id', me.user_id).order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, from + 999);
    if (page.error) throw page.error;
    rows.push(...(page.data as AttemptRow[]));
    if (page.data.length < 1000) break;
  }
  const records = await Promise.all((['storm', 'streak'] as const).map(async (mode) => {
    const best = await db().from('chess_puzzle_runs').select('score').eq('user_id', me.user_id).eq('mode', mode).order('score', { ascending: false }).limit(1);
    if (best.error) throw best.error;
    return [mode, (best.data[0] as { score: number } | undefined)?.score ?? null] as const;
  }));
  const today = romeDate();
  const dailyDates = rows.filter((row) => row.mode === 'daily' && row.solved).map((row) => romeDate(new Date(row.created_at)));
  const dailyTried = rows.some((row) => row.mode === 'daily' && romeDate(new Date(row.created_at)) === today);
  return {
    rating: puzzleRating(me),
    stats: puzzleStats(rows),
    records: Object.fromEntries(records),
    daily: { streak: dailyStreak(dailyDates, today), solvedToday: dailyDates.includes(today), triedToday: dailyTried },
  };
}

const PERIOD_MS = { day: 86_400_000, week: 7 * 86_400_000, all: null } as const;

async function leaderboard(board: string, period: string) {
  if (board === 'rating') {
    const result = await db().rpc('chess_puzzle_rating_board');
    if (result.error) throw result.error;
    return result.data;
  }
  const { mode } = z.object({ mode: z.enum(['storm', 'streak']) }).parse({ mode: board });
  const { span } = z.object({ span: z.enum(['day', 'week', 'all']) }).parse({ span: period });
  const ms = PERIOD_MS[span];
  const since = new Date(ms === null ? 0 : Date.now() - ms).toISOString();
  const result = await db().rpc('chess_puzzle_run_board', { board: mode, since });
  if (result.error) throw result.error;
  return result.data;
}

/** /api/puzzles/... */
export async function puzzlesRoute(req: VercelRequest, path: string[]) {
  const action = path[1];
  if (req.method === 'GET' && action === 'daily') return dailyPuzzle();
  if (req.method === 'GET' && action === 'leaderboard') {
    const url = new URL(req.url ?? '/', 'http://local');
    return { rows: await leaderboard(url.searchParams.get('board') ?? '', url.searchParams.get('period') ?? 'all') };
  }
  const me = await requirePlayer(req);
  if (req.method === 'GET' && action === 'me') return myPuzzles(me);
  if (req.method === 'POST' && action === 'attempt') return saveAttempt(me, attemptBody.parse(req.body));
  if (req.method === 'POST' && action === 'run') return saveRun(me, runBody.parse(req.body));
  throw new HttpError(404, 'Endpoint non trovato.', 'not_found');
}
