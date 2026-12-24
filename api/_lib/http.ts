import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code = 'error') {
    super(message);
  }
}

export function json(res: VercelResponse, status: number, body: unknown) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

export function method(req: VercelRequest, allowed: string[]) {
  if (!allowed.includes(req.method ?? 'GET')) throw new HttpError(405, 'Metodo non consentito.', 'method_not_allowed');
}

export function segments(req: VercelRequest) {
  return new URL(req.url ?? '/', 'http://local').pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
}

const MISSING = new Set(['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205']);

export function handleError(res: VercelResponse, error: unknown) {
  if (error instanceof HttpError) return json(res, error.status, { error: error.message, code: error.code });
  if (error instanceof ZodError) return json(res, 400, { error: 'Richiesta non valida.', code: 'invalid_request' });
  console.error(error);
  // A table, column or function the database does not have yet: a migration still to apply, not a crash.
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && MISSING.has(code)) return json(res, 503, { error: 'Funzione non ancora attiva sul server.', code: 'not_ready' });
  return json(res, 500, { error: 'Errore del server.', code: 'server_error' });
}
