import type { Request, Response } from 'express';
import { verifyToken } from '../auth.js';

type AuthedRequest = Request & { authChecked?: boolean; authUserId?: string };

export function getRequestUserId(req: Request): string | undefined {
  const authed = req as AuthedRequest;
  // The app middleware resolves the token against the user's session version;
  // the fallback keeps unit-style requests working without the middleware.
  if (authed.authChecked) return authed.authUserId;
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return undefined;
  return verifyToken(auth.slice('Bearer '.length).trim()) ?? undefined;
}

/** Reject the request with 401 unless a valid, unexpired token is present. */
export function requireUserId(req: Request, res: Response): string | undefined {
  const userId = getRequestUserId(req);
  if (!userId) {
    res.status(401).json({ error: 'Sign in required' });
    return undefined;
  }
  return userId;
}
