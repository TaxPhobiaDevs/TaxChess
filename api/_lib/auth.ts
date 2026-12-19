import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { VercelRequest } from '@vercel/node';
import { HttpError } from './http.js';
import type { Profile } from '../../shared/types.js';

function config() {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(503, 'Server non configurato.', 'not_configured');
  return { url, key };
}

// The schema is not generated, so rows are typed at the call sites with the shared interfaces.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cached: SupabaseClient<any, 'public', any> | undefined;
export function db() {
  if (!cached) {
    const { url, key } = config();
    cached = createClient<any, 'public', any>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return cached;
}

function discordIdentity(user: User) {
  const identity = user.identities?.find((item) => item.provider === 'discord');
  const id = identity?.identity_data?.provider_id ?? identity?.identity_data?.sub;
  if (!identity || !id || !/^\d{5,25}$/.test(String(id))) {
    throw new HttpError(403, 'Serve un account Discord verificato.', 'discord_required');
  }
  return String(id);
}

function displayName(user: User) {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const claims = (meta.custom_claims ?? {}) as Record<string, unknown>;
  const candidates = [claims.global_name, meta.full_name, meta.name, meta.user_name, meta.preferred_username];
  const name = candidates.find((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return (name ?? 'Giocatore').trim().slice(0, 40);
}

/** Verifies the bearer token and returns the chess profile. With sync, name and avatar are refreshed from Discord. */
export async function requirePlayer(req: VercelRequest, sync = false): Promise<Profile> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'Accedi con Discord per giocare.', 'unauthorized');
  const { data, error } = await db().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Sessione scaduta, accedi di nuovo.', 'unauthorized');
  const user = data.user;
  if (!sync) {
    const existing = await db().from('chess_profiles').select('*').eq('user_id', user.id).maybeSingle();
    if (existing.error) throw existing.error;
    if (existing.data) return existing.data as unknown as Profile;
  }
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const avatar = typeof meta.avatar_url === 'string' ? meta.avatar_url : null;
  const row = { user_id: user.id, discord_id: discordIdentity(user), username: displayName(user), avatar_url: avatar };
  const result = await db().from('chess_profiles').upsert(row, { onConflict: 'user_id' }).select('*').single();
  if (result.error) throw result.error;
  return result.data as unknown as Profile;
}
