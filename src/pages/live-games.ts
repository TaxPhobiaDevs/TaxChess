import type { GameWithPlayers } from '@shared/types';
import { supabase } from '@/lib/supabase';

const SELECT = '*, white:chess_profiles!white_id(user_id,username,avatar_url,ratings), black:chess_profiles!black_id(user_id,username,avatar_url,ratings)';

/** Active games, optionally limited to one player. Stale ones (clock long gone) are hidden. */
export async function fetchLiveGames(userId: string | null): Promise<GameWithPlayers[]> {
  let query = supabase.from('chess_games').select(SELECT).eq('status', 'active').order('created_at', { ascending: false }).limit(30);
  if (userId) query = query.or(`white_id.eq.${userId},black_id.eq.${userId}`);
  const { data, error } = await query;
  if (error) throw error;
  const cutoff = Date.now() - 3 * 3600_000;
  return (data as unknown as GameWithPlayers[]).filter((game) => Date.parse(game.turn_started_at ?? game.created_at) > cutoff);
}
