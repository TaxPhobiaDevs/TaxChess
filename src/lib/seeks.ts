import { useEffect, useState } from 'react';
import type { SeekRow } from '@shared/types';
import { supabase } from './supabase';

const SELECT = '*, profile:chess_profiles!user_id(user_id,username,avatar_url,ratings)';

export async function fetchOpenSeeks(): Promise<SeekRow[]> {
  const { data, error } = await supabase.from('chess_seeks').select(SELECT)
    .is('game_id', null).eq('is_private', false).gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false }).limit(40);
  if (error) throw error;
  return data as unknown as SeekRow[];
}

/** Public seeks in the lobby, kept fresh by realtime plus a slow poll as a safety net. */
export function useOpenSeeks() {
  const [seeks, setSeeks] = useState<SeekRow[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => fetchOpenSeeks().then((rows) => { if (!cancelled) setSeeks(rows); }).catch(() => { if (!cancelled) setSeeks((current) => current ?? []); });
    void load();
    const channel = supabase.channel('lobby-seeks')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chess_seeks' }, () => void load())
      .subscribe();
    const poll = window.setInterval(() => { if (!document.hidden) void load(); }, 8000);
    return () => { cancelled = true; window.clearInterval(poll); void supabase.removeChannel(channel); };
  }, []);
  return seeks;
}

/** Resolves once the seek is taken, with the id of the game created from it. */
export function watchSeek(seekId: string, onGame: (gameId: string) => void): () => void {
  let done = false;
  const finish = (gameId: string) => { if (!done) { done = true; onGame(gameId); } };
  const check = async () => {
    const { data } = await supabase.from('chess_seeks').select('game_id').eq('id', seekId).maybeSingle();
    if (data?.game_id) finish(data.game_id as string);
  };
  const channel = supabase.channel(`seek:${seekId}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chess_seeks', filter: `id=eq.${seekId}` }, (payload) => {
      const gameId = (payload.new as { game_id?: string | null }).game_id;
      if (gameId) finish(gameId);
    })
    .subscribe();
  const poll = window.setInterval(() => void check(), 3000);
  return () => { done = true; window.clearInterval(poll); void supabase.removeChannel(channel); };
}
