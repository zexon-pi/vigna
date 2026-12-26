import cors from 'cors';
import type { RequestHandler } from 'express';

/**
 * Origin allowlist for the API.
 *
 * The client talks to the server with `Authorization: Bearer` headers (no
 * cookies), so credentialed CORS is never needed. Origins are only reflected
 * for exact allowlist matches; a wildcard is never combined with credentials.
 */

const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function normalizeOrigin(value: string): string | undefined {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.origin.toLowerCase();
  } catch {
    return undefined;
  }
}

/** Every origin the deployment explicitly trusts: APP_URL plus ALLOWED_ORIGINS. */
export function configuredOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = [env.APP_URL ?? '', ...(env.ALLOWED_ORIGINS ?? '').split(/[\s,;]+/)];
  const origins = new Set<string>();
  for (const entry of raw) {
    const origin = normalizeOrigin(entry);
    if (origin) origins.add(origin);
  }
  return [...origins];
}

export interface CorsPolicy {
  /** Rejects requests whose Origin is not trusted, before any handler runs. */
  originGuard: RequestHandler;
  /** Reflects the allowlisted Origin and answers OPTIONS preflight. */
  corsMiddleware: RequestHandler;
  isAllowed: (origin: string | undefined) => boolean;
  allowlist: string[];
  allowLoopback: boolean;
}

export function createCorsPolicy(env: NodeJS.ProcessEnv = process.env): CorsPolicy {
  const allowlist = configuredOrigins(env);
  // Local development only: the Vite dev server picks an arbitrary port.
  const allowLoopback = env.NODE_ENV !== 'production';

  const isAllowed = (origin: string | undefined): boolean => {
    if (!origin) return true; // no Origin header: server-to-server, curl, webhooks
    const origin_ = origin.toLowerCase();
    if (allowlist.includes(origin_)) return true;
    return allowLoopback && LOOPBACK_ORIGIN.test(origin_);
  };

  const originGuard: RequestHandler = (req, res, next) => {
    const origin = req.headers.origin;
    // Inbound webhooks come from third parties that send arbitrary Origins and
    // are authenticated by their own signature, so CORS does not apply there.
    if (req.path.startsWith('/webhook/') || isAllowed(origin)) {
      next();
      return;
    }
    res.status(403).json({ error: `Origin not allowed: ${origin}` });
  };

  const corsMiddleware = cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const origin_ = origin.toLowerCase();
      if (isAllowed(origin_)) return callback(null, origin_);
      return callback(new Error('Origin not allowed'));
    },
    credentials: false,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
      'x-vigna-timestamp',
      'x-vigna-nonce',
      'x-vigna-signature',
      'x-hub-signature-256',
    ],
    exposedHeaders: ['x-request-id', 'Idempotent-Replay'],
    maxAge: 600,
    optionsSuccessStatus: 204,
  });

  return { originGuard, corsMiddleware, isAllowed, allowlist, allowLoopback };
}
