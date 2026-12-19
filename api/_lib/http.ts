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

export function handleError(res: VercelResponse, error: unknown) {
  if (error instanceof HttpError) return json(res, error.status, { error: error.message, code: error.code });
  if (error instanceof ZodError) return json(res, 400, { error: 'Richiesta non valida.', code: 'invalid_request' });
  console.error(error);
  return json(res, 500, { error: 'Errore del server.', code: 'server_error' });
}
