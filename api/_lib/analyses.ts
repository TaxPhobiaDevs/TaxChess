import { z } from 'zod';
import { analysisStrength, ENGINE_VERSION, MAX_DEPTH, MIN_DEPTH, PV_LENGTH } from '../../shared/analysis.js';
import type { GameRow } from '../../shared/types.js';
import { db } from './auth.js';
import { HttpError } from './http.js';

const uci = z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/);
const body = z.object({
  engine: z.enum(['lite', 'full']),
  version: z.literal(ENGINE_VERSION),
  depth: z.number().int().min(MIN_DEPTH).max(MAX_DEPTH),
  results: z.array(z.object({
    best: uci.nullable(),
    lines: z.array(z.object({
      multipv: z.number().int().min(1).max(2),
      depth: z.number().int().min(0).max(245),
      score: z.union([z.object({ cp: z.number().int() }).strict(), z.object({ mate: z.number().int() }).strict()]),
      pv: z.array(uci).max(PV_LENGTH),
    })).min(1).max(2),
  })),
});

/** Stores the analysis unless the game already has one at least as precise. Returns whether it was kept. */
export async function saveAnalysis(game: GameRow, userId: string, input: unknown): Promise<boolean> {
  if (game.status !== 'finished') throw new HttpError(409, 'La partita non è finita.', 'game_active');
  const analysis = body.parse(input);
  if (analysis.results.length !== game.ply + 1) throw new HttpError(400, 'L\'analisi non corrisponde alla partita.', 'invalid_analysis');
  const row = { ...analysis, user_id: userId, strength: analysisStrength(analysis), created_at: new Date().toISOString() };

  const inserted = await db().from('chess_analyses').upsert({ game_id: game.id, ...row }, { onConflict: 'game_id', ignoreDuplicates: true }).select('game_id');
  if (inserted.error) throw inserted.error;
  if (inserted.data.length) return true;
  // The comparison runs inside the update, so two uploads at once cannot leave the weaker one.
  const replaced = await db().from('chess_analyses').update(row).eq('game_id', game.id).lt('strength', row.strength).select('game_id');
  if (replaced.error) throw replaced.error;
  return replaced.data.length > 0;
}
