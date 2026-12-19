import type { StoredAnalysis } from '@shared/analysis';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';

/** The most precise analysis anyone made of a game, kept on the server. */
export interface SharedAnalysis extends StoredAnalysis {
  user_id: string | null;
  profile: { username: string } | null;
}

export async function fetchSharedAnalysis(gameId: string): Promise<SharedAnalysis | null> {
  const { data, error } = await supabase.from('chess_analyses')
    .select('engine,version,depth,results,user_id,profile:chess_profiles(username)').eq('game_id', gameId).maybeSingle();
  if (error) throw error;
  return data as unknown as SharedAnalysis | null;
}

/** Sends an analysis to the server, which keeps it only if it is more precise than the stored one. */
export async function shareAnalysis(gameId: string, { engine, version, depth, results }: StoredAnalysis): Promise<boolean> {
  const { saved } = await api<{ saved: boolean }>(`games/${gameId}/analysis`, { method: 'POST', body: { engine, version, depth, results } });
  return saved;
}

// The viewer's own analyses stay in this browser, next to the engine files.
const CACHE_NAME = 'taxchess-analyses-v1';
const keyOf = (gameId: string) => `/own-analysis/${gameId}`;

export async function loadOwnAnalysis(gameId: string): Promise<StoredAnalysis | null> {
  const stored = await (await caches.open(CACHE_NAME)).match(keyOf(gameId));
  return stored ? (await stored.json()) as StoredAnalysis : null;
}

export async function saveOwnAnalysis(gameId: string, analysis: StoredAnalysis): Promise<void> {
  await (await caches.open(CACHE_NAME)).put(keyOf(gameId), Response.json(analysis));
}
