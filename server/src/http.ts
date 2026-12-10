import type { Request, Response, NextFunction } from 'express';
import { ZodError, type ZodType } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw result.error;
  return result.data;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path.join('.');
    return res.status(400).json({ error: field ? `${field}: ${first.message}` : first?.message ?? 'Invalid input.' });
  }
  // Malformed or oversized request bodies are the client's mistake, not a server error.
  const status = (err as { status?: number; type?: string })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const type = (err as { type?: string }).type;
    return res.status(status).json({ error: type === 'entity.too.large' ? 'That request is too large.' : status === 400 ? 'The request could not be read.' : 'The request was refused.' });
  }
  const code = (err as { code?: string })?.code;
  if (code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'That file is larger than the upload limit.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}

/**
 * Refuses changes (POST, PUT, PATCH, DELETE) sent from another website's page. Browsers attach an
 * Origin header to these requests; it must match the address the app is served from. SameSite cookies
 * already block most cross-site requests; this also covers sibling subdomains and older browsers.
 */
export function sameOriginOnly(allowed: string[] = []) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    const origin = req.headers.origin;
    if (!origin || isSameOrigin(origin, req.headers.host, allowed)) return next();
    res.status(403).json({ error: 'Requests from other websites are not allowed.' });
  };
}

export function isSameOrigin(origin: string, host: string | undefined, allowed: string[] = []) {
  if (allowed.includes(origin)) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
