import { createHmac } from 'node:crypto';
import type { VercelRequest } from '@vercel/node';
import { z } from 'zod';
import { CHESSCOM_USERNAME, chesscomRatings, type ChesscomStats } from '../../shared/chesscom.js';
import type { Profile } from '../../shared/types.js';
import { db, requirePlayer } from './auth.js';
import { HttpError } from './http.js';

const REFRESH_MS = 6 * 3_600_000;

/** The code a player puts in the Location field of their Chess.com profile to prove it is theirs: fixed per player, unguessable without the server key. */
export function linkCode(userId: string) {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new HttpError(503, 'Server non configurato.', 'not_configured');
  return `taxchess-${createHmac('sha256', secret).update(`chesscom:${userId}`).digest('hex').slice(0, 8)}`;
}

async function chesscom<T>(path: string, timeoutMs = 8000): Promise<T> {
  const response = await fetch(`https://api.chess.com/pub/player/${path}`, {
    headers: { 'User-Agent': 'TaxChess', Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status === 404) throw new HttpError(404, 'Su Chess.com non esiste questo utente.', 'chesscom_not_found');
  if (!response.ok) throw new HttpError(502, 'Chess.com non risponde, riprova tra poco.', 'chesscom_down');
  return response.json() as Promise<T>;
}

async function saveRatings(userId: string, username: string | null): Promise<Profile> {
  const ratings = username ? chesscomRatings(await chesscom<ChesscomStats>(`${username}/stats`)) : {};
  const saved = await db().from('chess_profiles')
    .update({ chesscom_username: username, chesscom_checked_at: username ? new Date().toISOString() : null, ratings })
    .eq('user_id', userId).select('*').single();
  if (saved.error?.code === '23505') throw new HttpError(409, 'Questo account Chess.com è già collegato a un altro giocatore.', 'chesscom_taken');
  if (saved.error) throw saved.error;
  return saved.data as unknown as Profile;
}

/** Ratings follow Chess.com: refreshed at most every few hours, and a Chess.com outage keeps the old ones. */
export async function freshRatings(profile: Profile): Promise<Profile> {
  const username = profile.chesscom_username;
  if (!username) return profile;
  if (profile.chesscom_checked_at && Date.now() - Date.parse(profile.chesscom_checked_at) < REFRESH_MS) return profile;
  const update: Partial<Profile> = { chesscom_checked_at: new Date().toISOString() };
  try {
    // shortcut: refreshed inside /api/me with a short timeout so a slow Chess.com never holds the page; move to a cron if it slows logins.
    update.ratings = chesscomRatings(await chesscom<ChesscomStats>(`${username}/stats`, 2500));
  } catch (error) {
    console.error(error); // keeps the old ratings, and waits for the next refresh instead of retrying at every page
  }
  // Only if still linked to the same account: an unlink during the fetch wins.
  const saved = await db().from('chess_profiles').update(update)
    .eq('user_id', profile.user_id).eq('chesscom_username', username).select('*').maybeSingle();
  if (saved.error) { console.error(saved.error); return profile; }
  return (saved.data as unknown as Profile | null) ?? profile;
}

/** /api/chesscom: GET the code, POST { username } to link after the check, DELETE to unlink. */
export async function chesscomRoute(req: VercelRequest) {
  const me = await requirePlayer(req);
  if (req.method === 'GET') return { code: linkCode(me.user_id) };
  if (req.method === 'DELETE') return { profile: await saveRatings(me.user_id, null) };
  if (req.method !== 'POST') throw new HttpError(405, 'Metodo non consentito.', 'method_not_allowed');
  const { username } = z.object({ username: z.string().trim().regex(CHESSCOM_USERNAME) }).parse(req.body);
  const name = username.toLowerCase();
  const player = await chesscom<{ location?: unknown }>(name);
  const location = typeof player.location === 'string' ? player.location : '';
  if (!location.includes(linkCode(me.user_id))) {
    throw new HttpError(400, 'Il codice non è ancora nel campo Località del profilo Chess.com. Salvalo e riprova: a volte Chess.com ci mette qualche minuto.', 'chesscom_code_missing');
  }
  return { profile: await saveRatings(me.user_id, name) };
}
