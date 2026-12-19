import { Chess } from 'chess.js';
import { applyMoveToClock, fallenFlag, firstMoveExpired, type Color } from '../../shared/clock.js';
import { boardOutcome, colorOfTurn, hasMatingMaterial, parseUci, replay, scoreFor, START_FEN, type Result, type Termination } from '../../shared/game-rules.js';
import { glickoUpdate, INITIAL_RATING, type Rating } from '../../shared/glicko.js';
import { categoryOf, isValidControl, type Category, type TimeControl } from '../../shared/time-controls.js';
import type { GameRow, Profile } from '../../shared/types.js';
import { db } from './auth.js';
import { HttpError } from './http.js';

const gamesTable = () => db().from('chess_games');

function ratingOf(profile: Profile, category: Category): Rating {
  return profile.ratings?.[category] ?? INITIAL_RATING;
}

export async function loadGame(id: string): Promise<GameRow> {
  const result = await gamesTable().select('*').eq('id', id).maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) throw new HttpError(404, 'Partita non trovata.', 'game_not_found');
  return result.data as unknown as GameRow;
}

export function colorOfPlayer(game: GameRow, userId: string): Color {
  if (game.white_id === userId) return 'white';
  if (game.black_id === userId) return 'black';
  throw new HttpError(403, 'Non sei un giocatore di questa partita.', 'not_a_player');
}

export async function createGame(white: Profile, black: Profile, control: TimeControl, rated: boolean): Promise<GameRow> {
  if (!isValidControl(control)) throw new HttpError(400, 'Controllo del tempo non valido.', 'invalid_control');
  const category = categoryOf(control);
  const result = await gamesTable().insert({
    white_id: white.user_id,
    black_id: black.user_id,
    category,
    base_seconds: control.base,
    inc_seconds: control.inc,
    rated,
    fen: START_FEN,
    white_ms: control.base * 1000,
    black_ms: control.base * 1000,
    turn_started_at: new Date().toISOString(),
    white_rating: Math.round(ratingOf(white, category).rating),
    black_rating: Math.round(ratingOf(black, category).rating),
  }).select('*').single();
  if (result.error) throw result.error;
  return result.data as unknown as GameRow;
}

interface Finish {
  result: Result | null;
  termination: Termination;
}

/** Writes the end of a game and, for rated games, the Glicko-2 update of both players. */
async function finish(game: GameRow, outcome: Finish, patch: Record<string, unknown>, expectedPly: number): Promise<GameRow> {
  const aborted = outcome.result === null;
  const update: Record<string, unknown> = {
    ...patch,
    status: aborted ? 'aborted' : 'finished',
    result: outcome.result,
    termination: outcome.termination,
    draw_offer_by: null,
    ended_at: new Date().toISOString(),
  };
  if (game.rated && !aborted) {
    const profiles = await db().from('chess_profiles').select('*').in('user_id', [game.white_id, game.black_id]);
    if (profiles.error) throw profiles.error;
    const rows = profiles.data as unknown as Profile[];
    const white = rows.find((row) => row.user_id === game.white_id);
    const black = rows.find((row) => row.user_id === game.black_id);
    if (white && black) {
      const whiteBefore = ratingOf(white, game.category);
      const blackBefore = ratingOf(black, game.category);
      const whiteAfter = glickoUpdate(whiteBefore, blackBefore, scoreFor(outcome.result!, 'white'));
      const blackAfter = glickoUpdate(blackBefore, whiteBefore, scoreFor(outcome.result!, 'black'));
      update.white_delta = Math.round(whiteAfter.rating) - Math.round(whiteBefore.rating);
      update.black_delta = Math.round(blackAfter.rating) - Math.round(blackBefore.rating);
      const saves = await Promise.all([
        db().from('chess_profiles').update({ ratings: { ...white.ratings, [game.category]: whiteAfter } }).eq('user_id', white.user_id),
        db().from('chess_profiles').update({ ratings: { ...black.ratings, [game.category]: blackAfter } }).eq('user_id', black.user_id),
      ]);
      for (const save of saves) if (save.error) throw save.error;
    }
  }
  const result = await gamesTable().update(update).eq('id', game.id).eq('status', 'active').eq('ply', expectedPly).select('*').maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) throw new HttpError(409, 'La partita è cambiata, riprova.', 'conflict');
  return result.data as unknown as GameRow;
}

function clockState(game: GameRow) {
  return {
    whiteMs: game.white_ms,
    blackMs: game.black_ms,
    turnStartedAt: game.turn_started_at ? Date.parse(game.turn_started_at) : null,
    turn: (game.ply % 2 === 0 ? 'white' : 'black') as Color,
    incrementMs: game.inc_seconds * 1000,
  };
}

function requireActive(game: GameRow) {
  if (game.status !== 'active') throw new HttpError(409, 'La partita è già terminata.', 'game_over');
}

function timeoutOutcome(game: GameRow, loser: Color): Finish {
  const winner: Color = loser === 'white' ? 'black' : 'white';
  if (!hasMatingMaterial(game.fen, winner)) return { result: '1/2-1/2', termination: 'timeout' };
  return { result: winner === 'white' ? '1-0' : '0-1', termination: 'timeout' };
}

export async function playMove(game: GameRow, userId: string, uci: string): Promise<GameRow> {
  requireActive(game);
  const color = colorOfPlayer(game, userId);
  const state = clockState(game);
  if (state.turn !== color) throw new HttpError(409, 'Non è il tuo turno.', 'not_your_turn');
  const parsed = parseUci(uci);
  if (!parsed) throw new HttpError(400, 'Mossa non valida.', 'invalid_move');

  const now = Date.now();
  const clock = applyMoveToClock(state, color, game.ply, now);
  if (!clock.ok) return finish(game, timeoutOutcome(game, clock.flagged), {}, game.ply);

  const chess = replay(game.uci);
  let move;
  try {
    move = chess.move(parsed);
  } catch {
    throw new HttpError(400, 'Mossa illegale.', 'illegal_move');
  }
  const outcome = boardOutcome(chess);
  const moverMs = color === 'white' ? clock.whiteMs : clock.blackMs;
  const patch = {
    uci: [...game.uci, uci],
    san: [...game.san, move.san],
    clocks: [...game.clocks, moverMs],
    fen: chess.fen(),
    white_ms: clock.whiteMs,
    black_ms: clock.blackMs,
    turn_started_at: new Date(now).toISOString(),
    draw_offer_by: null,
  };
  if (outcome.result) return finish(game, { result: outcome.result, termination: outcome.termination! }, patch, game.ply);

  const result = await gamesTable().update(patch).eq('id', game.id).eq('status', 'active').eq('ply', game.ply).select('*').maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) throw new HttpError(409, 'La partita è cambiata, riprova.', 'conflict');
  return result.data as unknown as GameRow;
}

export async function resign(game: GameRow, userId: string): Promise<GameRow> {
  requireActive(game);
  const color = colorOfPlayer(game, userId);
  if (game.ply < 2) throw new HttpError(409, 'Prima di due mosse puoi solo annullare la partita.', 'use_abort');
  return finish(game, { result: color === 'white' ? '0-1' : '1-0', termination: 'resignation' }, {}, game.ply);
}

export async function abort(game: GameRow, userId: string): Promise<GameRow> {
  requireActive(game);
  colorOfPlayer(game, userId);
  if (game.ply >= 2) throw new HttpError(409, 'Troppo tardi per annullare.', 'too_late');
  return finish(game, { result: null, termination: 'aborted' }, {}, game.ply);
}

/** Anyone can ask the server to check the clock: the server decides. */
export async function claimFlag(game: GameRow): Promise<GameRow> {
  if (game.status !== 'active') return game;
  const state = clockState(game);
  const now = Date.now();
  if (firstMoveExpired(state, game.ply, now)) return finish(game, { result: null, termination: 'aborted' }, {}, game.ply);
  const flagged = fallenFlag(state, game.ply, now);
  if (!flagged) return game;
  return finish(game, timeoutOutcome(game, flagged), { [flagged === 'white' ? 'white_ms' : 'black_ms']: 0 }, game.ply);
}

export async function drawAction(game: GameRow, userId: string, action: 'offer' | 'accept' | 'decline'): Promise<GameRow> {
  requireActive(game);
  const color = colorOfPlayer(game, userId);
  if (game.ply < 2) throw new HttpError(409, 'Troppo presto per proporre la patta.', 'too_early');
  const opponent: Color = color === 'white' ? 'black' : 'white';
  if (action === 'accept') {
    if (game.draw_offer_by !== opponent) throw new HttpError(409, 'Nessuna offerta da accettare.', 'no_offer');
    return finish(game, { result: '1/2-1/2', termination: 'agreement' }, {}, game.ply);
  }
  const patch = action === 'offer'
    ? game.draw_offer_by ? null : { draw_offer_by: color }
    : game.draw_offer_by === opponent ? { draw_offer_by: null } : null;
  if (!patch) return game;
  const result = await gamesTable().update(patch).eq('id', game.id).eq('status', 'active').select('*').single();
  if (result.error) throw result.error;
  return result.data as unknown as GameRow;
}

export async function rematch(game: GameRow, me: Profile): Promise<GameRow> {
  if (game.status === 'active') throw new HttpError(409, 'La partita è ancora in corso.', 'game_active');
  if (game.rematch_game_id) return game;
  colorOfPlayer(game, me.user_id);
  if (!game.rematch_by) {
    const result = await gamesTable().update({ rematch_by: me.user_id }).eq('id', game.id).is('rematch_by', null).select('*').maybeSingle();
    if (result.error) throw result.error;
    return (result.data as unknown as GameRow | null) ?? loadGame(game.id);
  }
  if (game.rematch_by === me.user_id) return game;
  const profiles = await db().from('chess_profiles').select('*').in('user_id', [game.white_id, game.black_id]);
  if (profiles.error) throw profiles.error;
  const rows = profiles.data as unknown as Profile[];
  const oldWhite = rows.find((row) => row.user_id === game.white_id)!;
  const oldBlack = rows.find((row) => row.user_id === game.black_id)!;
  const next = await createGame(oldBlack, oldWhite, { base: game.base_seconds, inc: game.inc_seconds }, game.rated);
  const result = await gamesTable().update({ rematch_game_id: next.id }).eq('id', game.id).is('rematch_game_id', null).select('*').single();
  if (result.error) throw result.error;
  return result.data as unknown as GameRow;
}

/** Only used by tests and the move handler's replay: exposes whose turn it is for a stored game. */
export function turnOf(game: GameRow): Color {
  return colorOfTurn(new Chess(game.fen));
}
