import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';

export interface RateLimitOptions {
  db: DatabaseSync;
  windowMs: number;
  max: number;
}

export function createRateLimiter({ db, windowMs, max }: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Use socket remoteAddress to prevent X-Forwarded-For IP spoofing
    const clientIp = req.socket?.remoteAddress || req.ip || 'unknown';
    const slug = String(req.params.slug || req.path);
    const key = `${clientIp}:${slug}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    db.prepare('DELETE FROM rate_limits WHERE key = ? AND ts <= ?').run(key, cutoff);
    const row = db
      .prepare('SELECT COUNT(*) as cnt, MIN(ts) as oldest FROM rate_limits WHERE key = ?')
      .get(key) as { cnt: number; oldest: number | null };

    if (row.cnt >= max) {
      const retryAfterMs = (row.oldest ?? now) + windowMs - now;
      const retryAfterSec = Math.max(1, Math.ceil(retryAfterMs / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests, please slow down',
        retryAfterSec,
      });
      return;
    }

    db.prepare('INSERT INTO rate_limits (key, ts) VALUES (?, ?)').run(key, now);
    next();
  };
}
