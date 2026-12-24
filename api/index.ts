import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { categoryOf, isValidControl, type TimeControl } from '../shared/time-controls.js';
import type { Profile, SeekRow } from '../shared/types.js';
import { saveAnalysis } from './_lib/analyses.js';
import { chesscomRoute, freshRatings } from './_lib/chesscom.js';
import { puzzlesRoute } from './_lib/puzzles.js';
import { db, requirePlayer } from './_lib/auth.js';
import { abort, claimFlag, createGame, drawAction, loadGame, playMove, rematch, resign } from './_lib/games.js';
import { handleError, HttpError, json, method, segments } from './_lib/http.js';

const MAX_OPEN_SEEKS = 8;
const RATED_WINDOW = 400;

const seekBody = z.object({
  base: z.number().int(),
  inc: z.number().int(),
  rated: z.boolean(),
  color: z.enum(['white', 'black', 'random']).default('random'),
  private: z.boolean().default(false),
});

const idParam = z.string().uuid();

function pickColors(creator: Profile, other: Profile, color: SeekRow['color']) {
  const creatorIsWhite = color === 'random' ? Math.random() < 0.5 : color === 'white';
  return creatorIsWhite ? { white: creator, black: other } : { white: other, black: creator };
}

async function profileById(id: string): Promise<Profile> {
  const result = await db().from('chess_profiles').select('*').eq('user_id', id).maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) throw new HttpError(404, 'Giocatore non trovato.', 'player_not_found');
  return result.data as unknown as Profile;
}

async function acceptSeek(seek: SeekRow, me: Profile) {
  if (seek.user_id === me.user_id) throw new HttpError(409, 'Non puoi accettare la tua sfida.', 'own_seek');
  if (seek.game_id) throw new HttpError(409, 'La sfida è già stata accettata.', 'seek_taken');
  if (Date.parse(seek.expires_at) < Date.now()) throw new HttpError(410, 'La sfida è scaduta.', 'seek_expired');
  const creator = await profileById(seek.user_id);
  const { white, black } = pickColors(creator, me, seek.color);
  const game = await createGame(white, black, { base: seek.base_seconds, inc: seek.inc_seconds }, seek.rated);
  // Claim the seek only now so a failed game insert never burns it; the guard makes concurrent accepts safe.
  const claimed = await db().from('chess_seeks').update({ game_id: game.id }).eq('id', seek.id).is('game_id', null).select('id').maybeSingle();
  if (claimed.error) throw claimed.error;
  if (!claimed.data) {
    await db().from('chess_games').delete().eq('id', game.id);
    throw new HttpError(409, 'La sfida è già stata accettata.', 'seek_taken');
  }
  return game;
}

async function seeksRoute(req: VercelRequest, res: VercelResponse, path: string[]) {
  if (req.method === 'GET' && path.length === 2) {
    // Challenge links are private seeks: anyone holding the unguessable id may read it, so it goes through the server.
    const found = await db().from('chess_seeks').select('*, profile:chess_profiles!user_id(user_id,username,avatar_url,ratings)').eq('id', idParam.parse(path[1])).maybeSingle();
    if (found.error) throw found.error;
    if (!found.data) throw new HttpError(404, 'Sfida non trovata.', 'seek_not_found');
    return json(res, 200, { seek: found.data });
  }
  const me = await requirePlayer(req);
  if (path.length === 1) {
    method(req, ['POST']);
    const body = seekBody.parse(req.body);
    const control: TimeControl = { base: body.base, inc: body.inc };
    if (!isValidControl(control)) throw new HttpError(400, 'Controllo del tempo non valido.', 'invalid_control');
    const category = categoryOf(control);
    // The Chess.com rating of this category; without one, "at your level" has nothing to match on.
    const mine = me.ratings[category];
    const myRating = mine ? Math.round(mine.rating) : null;
    const now = new Date().toISOString();

    if (!body.private) {
      // Quick pairing: take a compatible public seek if one exists.
      let query = db().from('chess_seeks').select('*').is('game_id', null).eq('is_private', false)
        .eq('base_seconds', body.base).eq('inc_seconds', body.inc).eq('rated', body.rated)
        .neq('user_id', me.user_id).gt('expires_at', now).order('created_at', { ascending: true }).limit(10);
      // Players without a Chess.com rating match anyone, so nobody waits forever.
      if (body.rated && myRating !== null) query = query.or(`rating.is.null,and(rating.gte.${myRating - RATED_WINDOW},rating.lte.${myRating + RATED_WINDOW})`);
      const found = await query;
      if (found.error) throw found.error;
      for (const candidate of found.data as unknown as SeekRow[]) {
        const wants = candidate.color;
        const compatible = wants === 'random' || body.color === 'random' || wants !== body.color;
        if (!compatible) continue;
        try {
          const game = await acceptSeek(candidate, me);
          await db().from('chess_seeks').delete().eq('user_id', me.user_id).is('game_id', null).eq('is_private', false);
          return json(res, 200, { gameId: game.id });
        } catch (error) {
          if (error instanceof HttpError && error.code === 'seek_taken') continue;
          throw error;
        }
      }
      // One public seek at a time.
      await db().from('chess_seeks').delete().eq('user_id', me.user_id).is('game_id', null).eq('is_private', false);
    }

    const open = await db().from('chess_seeks').select('id', { count: 'exact', head: true }).eq('user_id', me.user_id).is('game_id', null);
    if ((open.count ?? 0) >= MAX_OPEN_SEEKS) throw new HttpError(429, 'Hai troppe sfide aperte.', 'too_many_seeks');
    const created = await db().from('chess_seeks').insert({
      user_id: me.user_id, category, base_seconds: body.base, inc_seconds: body.inc, rated: body.rated,
      color: body.color, is_private: body.private, rating: myRating,
    }).select('*').single();
    if (created.error) throw created.error;
    return json(res, 200, { seekId: (created.data as { id: string }).id });
  }

  const seekId = idParam.parse(path[1]);
  const lookup = await db().from('chess_seeks').select('*').eq('id', seekId).maybeSingle();
  if (lookup.error) throw lookup.error;
  const seek = lookup.data as unknown as SeekRow | null;
  if (!seek) throw new HttpError(404, 'Sfida non trovata.', 'seek_not_found');

  if (path.length === 3 && path[2] === 'accept') {
    method(req, ['POST']);
    const game = await acceptSeek(seek, me);
    return json(res, 200, { gameId: game.id });
  }
  if (path.length === 2) {
    method(req, ['DELETE']);
    if (seek.user_id !== me.user_id) throw new HttpError(403, 'Non è la tua sfida.', 'forbidden');
    const removed = await db().from('chess_seeks').delete().eq('id', seekId).is('game_id', null);
    if (removed.error) throw removed.error;
    return json(res, 200, { ok: true });
  }
  throw new HttpError(404, 'Endpoint non trovato.', 'not_found');
}

async function gamesRoute(req: VercelRequest, res: VercelResponse, path: string[]) {
  const gameId = idParam.parse(path[1]);
  const action = path[2];
  method(req, ['POST']);
  if (action === 'flag') {
    // No login needed: the server alone decides whether a flag has fallen.
    return json(res, 200, { game: await claimFlag(await loadGame(gameId)) });
  }
  const me = await requirePlayer(req);
  const game = await loadGame(gameId);
  switch (action) {
    case 'move': {
      const { uci } = z.object({ uci: z.string().max(5) }).parse(req.body);
      return json(res, 200, { game: await playMove(game, me.user_id, uci) });
    }
    case 'resign': return json(res, 200, { game: await resign(game, me.user_id) });
    case 'abort': return json(res, 200, { game: await abort(game, me.user_id) });
    case 'draw': {
      const { action: drawChoice } = z.object({ action: z.enum(['offer', 'accept', 'decline']) }).parse(req.body);
      return json(res, 200, { game: await drawAction(game, me.user_id, drawChoice) });
    }
    case 'analysis': return json(res, 200, { saved: await saveAnalysis(game, me.user_id, req.body) });
    case 'rematch': return json(res, 200, { game: await rematch(game, me) });
    default: throw new HttpError(404, 'Endpoint non trovato.', 'not_found');
  }
}

async function handler(req: VercelRequest, res: VercelResponse) {
  const path = segments(req);
  if (path[0] === 'health') return json(res, 200, { ok: true });
  if (path[0] === 'time') return json(res, 200, { now: Date.now() });
  if (path[0] === 'me' && path.length === 1) {
    method(req, ['GET']);
    return json(res, 200, { profile: await freshRatings(await requirePlayer(req, true)) });
  }
  if (path[0] === 'chesscom' && path.length === 1) return json(res, 200, await chesscomRoute(req));
  if (path[0] === 'seeks') return seeksRoute(req, res, path);
  if (path[0] === 'games' && path.length === 3) return gamesRoute(req, res, path);
  if (path[0] === 'puzzles' && path.length === 2) return json(res, 200, await puzzlesRoute(req, path));
  throw new HttpError(404, 'Endpoint non trovato.', 'not_found');
}

export default async function api(req: VercelRequest, res: VercelResponse) {
  try { await handler(req, res); } catch (error) { handleError(res, error); }
}
