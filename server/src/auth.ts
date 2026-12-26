import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { User } from '@automate/shared';

const DEV_FALLBACK_SECRET = 'automate-dev-secret-change-in-prod';
const TOKEN_SECRET = (() => {
  const configured = process.env.AUTH_SECRET;
  if (configured) {
    if (
      process.env.NODE_ENV === 'production' &&
      /change-me|default-secret|example|placeholder/i.test(configured)
    ) {
      throw new Error('AUTH_SECRET must be a unique production secret');
    }
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET must be set in production');
  }
  return DEV_FALLBACK_SECRET;
})();
const DEFAULT_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function tokenTtlMs(): number {
  const configured = Number(process.env.AUTH_TOKEN_TTL_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_TOKEN_TTL_MS;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expected, 'hex');
  if (actual.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actual, expectedBuf);
}

export function signToken(userId: string, tokenVersion = 0): string {
  const iat = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, ver: tokenVersion, iat, exp: iat + tokenTtlMs() })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export interface TokenClaims {
  uid: string;
  ver: number;
}

/** Verifies signature and expiry; carries the user's session version. */
export function verifyTokenPayload(token: string): TokenClaims | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      uid?: string;
      ver?: number;
      iat?: number;
      exp?: number;
    };
    if (!parsed.uid) return null;
    // Tokens always expire. Tokens issued before `exp` existed fall back to iat + TTL.
    const expiresAt =
      typeof parsed.exp === 'number'
        ? parsed.exp
        : typeof parsed.iat === 'number'
          ? parsed.iat + tokenTtlMs()
          : NaN;
    if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return null;
    return { uid: parsed.uid, ver: typeof parsed.ver === 'number' ? parsed.ver : 0 };
  } catch {
    return null;
  }
}

export function verifyToken(token: string): string | null {
  return verifyTokenPayload(token)?.uid ?? null;
}

export class UserStore {
  constructor(private db: DatabaseSync) {}

  register(email: string, name: string, password: string): { user: User; token: string } {
    const normalized = email.trim().toLowerCase();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db
        .prepare('SELECT id FROM users WHERE email = ?')
        .get(normalized) as { id: string } | undefined;
      if (existing) {
        this.db.exec('ROLLBACK');
        throw new Error('An account with this email already exists');
      }
      const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
      const createdAt = new Date().toISOString();
      const passwordHash = hashPassword(password);
      this.db
        .prepare(
          'INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(id, normalized, name.trim() || normalized, passwordHash, createdAt);
      this.db.exec('COMMIT');
      const user: User = {
        id,
        email: normalized,
        name: name.trim() || normalized,
        createdAt,
        emailVerified: false,
      };
      return { user, token: signToken(id, 0) };
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Swallow rollback errors; the original error takes precedence.
      }
      throw err;
    }
  }

  login(email: string, password: string): { user: User; token: string } {
    const normalized = email.trim().toLowerCase();
    const row = this.db
      .prepare(
        'SELECT id, email, name, password_hash, created_at, token_version, email_verified_at FROM users WHERE email = ?'
      )
      .get(normalized) as
      | {
          id: string;
          email: string;
          name: string;
          password_hash: string;
          created_at: string;
          token_version: number;
          email_verified_at: string | null;
        }
      | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new Error('Invalid email or password');
    }
    return {
      user: {
        id: row.id,
        email: row.email,
        name: row.name,
        createdAt: row.created_at,
        emailVerified: Boolean(row.email_verified_at),
      },
      token: signToken(row.id, Number(row.token_version) || 0),
    };
  }

  getTokenVersion(id: string): number | undefined {
    const row = this.db.prepare('SELECT token_version FROM users WHERE id = ?').get(id) as
      | { token_version: number }
      | undefined;
    return row ? Number(row.token_version) : undefined;
  }

  /** Invalidates every token issued for this user and returns the new version. */
  bumpTokenVersion(id: string): number {
    this.db
      .prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?')
      .run(id);
    return this.getTokenVersion(id) ?? 0;
  }

  getById(id: string): User | undefined {
    const row = this.db
      .prepare('SELECT id, email, name, created_at, email_verified_at FROM users WHERE id = ?')
      .get(id) as
      | { id: string; email: string; name: string; created_at: string; email_verified_at: string | null }
      | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      createdAt: row.created_at,
      emailVerified: Boolean(row.email_verified_at),
    };
  }

  getByEmail(email: string): User | undefined {
    const row = this.db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as { id: string } | undefined;
    return row ? this.getById(row.id) : undefined;
  }

  updatePassword(id: string, passwordHash: string): void {
    this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
  }

  markEmailVerified(id: string): void {
    this.db
      .prepare("UPDATE users SET email_verified_at = ? WHERE id = ? AND email_verified_at IS NULL")
      .run(new Date().toISOString(), id);
  }

  checkPassword(id: string, password: string): boolean {
    const row = this.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id) as
      | { password_hash: string }
      | undefined;
    return Boolean(row && verifyPassword(password, row.password_hash));
  }
}
