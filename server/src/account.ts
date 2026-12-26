import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Router, type Request, type RequestHandler } from 'express';
import { requireUserId } from './http/requestAuth.js';
import { hashPassword } from './auth.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { appBaseUrl, type EmailSender } from './email.js';
import type { RouteDeps } from './routes/deps.js';

const RESET_TTL_MS = 30 * 60 * 1000;
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RECOVERY_CODE_COUNT = 10;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(secret: string): Buffer {
  const clean = secret.replace(/=+$/, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function totpCodeFor(secret: string, atMs = Date.now(), stepSeconds = 30): string {
  const counter = Math.floor(atMs / 1000 / stepSeconds);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string, atMs = Date.now()): boolean {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  for (const drift of [-1, 0, 1]) {
    const candidate = totpCodeFor(secret, atMs + drift * 30_000);
    const a = Buffer.from(candidate);
    const b = Buffer.from(normalized);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }
  return false;
}

export function otpauthUrl(email: string, secret: string): string {
  const label = encodeURIComponent(`VIGNA:${email}`);
  const params = new URLSearchParams({
    secret,
    issuer: 'VIGNA',
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toLowerCase()).digest('hex');
}

export class AuthTokenStore {
  constructor(private db: DatabaseSync) {}

  issue(userId: string, kind: 'password_reset' | 'verify_email', ttlMs: number): string {
    const raw = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    this.db
      .prepare(
        'INSERT INTO auth_tokens (token_hash, user_id, kind, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(crypto.createHash('sha256').update(raw).digest('hex'), userId, kind, now + ttlMs, now);
    this.db.prepare('DELETE FROM auth_tokens WHERE expires_at <= ?').run(now);
    return raw;
  }

  consume(raw: string, kind: 'password_reset' | 'verify_email'): string | null {
    if (!raw) return null;
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    const row = this.db
      .prepare(
        'SELECT user_id FROM auth_tokens WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ?'
      )
      .get(hash, kind, Date.now()) as { user_id: string } | undefined;
    if (!row) return null;
    this.db
      .prepare('UPDATE auth_tokens SET used_at = ? WHERE token_hash = ?')
      .run(Date.now(), hash);
    return row.user_id;
  }
}

export class MfaStore {
  constructor(private db: DatabaseSync) {}

  isEnabled(userId: string): boolean {
    const row = this.db
      .prepare('SELECT enabled FROM user_mfa WHERE user_id = ?')
      .get(userId) as { enabled: number } | undefined;
    return Boolean(row?.enabled);
  }

  /** Stores a pending (not yet enabled) secret. */
  setup(userId: string, secret: string): void {
    this.db
      .prepare(
        `INSERT INTO user_mfa (user_id, secret, enabled, recovery_codes, created_at)
         VALUES (?, ?, 0, '[]', ?)
         ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, enabled = 0, recovery_codes = '[]'`
      )
      .run(userId, encryptSecret(secret), new Date().toISOString());
  }

  getPendingSecret(userId: string): string | null {
    const row = this.db
      .prepare('SELECT secret, enabled FROM user_mfa WHERE user_id = ?')
      .get(userId) as { secret: string; enabled: number } | undefined;
    if (!row || row.enabled) return null;
    return decryptSecret(row.secret);
  }

  enable(userId: string): string[] {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () =>
      crypto.randomBytes(5).toString('hex').match(/.{5}/g)!.join('-')
    );
    this.db
      .prepare('UPDATE user_mfa SET enabled = 1, recovery_codes = ? WHERE user_id = ?')
      .run(JSON.stringify(codes.map(hashCode)), userId);
    return codes;
  }

  disable(userId: string): void {
    this.db.prepare('DELETE FROM user_mfa WHERE user_id = ?').run(userId);
  }

  /** Consumes a one-time recovery code; each code stops working after use. */
  consumeRecoveryCode(userId: string, code: string): boolean {
    const row = this.db
      .prepare('SELECT recovery_codes FROM user_mfa WHERE user_id = ? AND enabled = 1')
      .get(userId) as { recovery_codes: string } | undefined;
    if (!row) return false;
    const hashes = JSON.parse(row.recovery_codes) as string[];
    const index = hashes.indexOf(hashCode(code));
    if (index < 0) return false;
    hashes.splice(index, 1);
    this.db
      .prepare('UPDATE user_mfa SET recovery_codes = ? WHERE user_id = ?')
      .run(JSON.stringify(hashes), userId);
    return true;
  }

  verify(userId: string, code: string): boolean {
    if (this.consumeRecoveryCode(userId, code)) return true;
    const secret = this.getEnabledSecret(userId);
    return secret ? verifyTotpCode(secret, code) : false;
  }

  private getEnabledSecret(userId: string): string | null {
    const row = this.db
      .prepare('SELECT secret FROM user_mfa WHERE user_id = ? AND enabled = 1')
      .get(userId) as { secret: string } | undefined;
    return row ? decryptSecret(row.secret) : null;
  }
}

export function accountRoutes(
  { userStore, authTokens, mfa, sendEmail }: RouteDeps,
  options: { throttle?: RequestHandler } = {}
): Router {
  const router = Router();
  const throttle: RequestHandler = options.throttle ?? ((_req, _res, next) => next());

  router.post('/api/auth/password-reset/request', throttle, async (req, res) => {
    const email = String((req.body as { email?: string }).email ?? '').trim();
    // Always answer the same way so the endpoint cannot enumerate accounts.
    res.json({ ok: true });
    if (!email) return;
    const user = userStore.getByEmail(email);
    if (!user) return;
    const token = authTokens.issue(user.id, 'password_reset', RESET_TTL_MS);
    const link = `${appBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
    try {
      await sendEmail({
        to: user.email,
        subject: 'Reset your VIGNA password',
        text: `Use this link within 30 minutes to choose a new password:\n\n${link}\n\nIf you did not request this, you can ignore this email.`,
      });
    } catch (err) {
      console.error('[email] password reset send failed:', err instanceof Error ? err.message : err);
    }
  });

  router.post('/api/auth/password-reset/confirm', throttle, (req, res) => {
    const { token, password } = req.body as { token?: string; password?: string };
    if (!token || !password || password.length < 8) {
      res.status(400).json({ error: 'A valid token and a password of 8+ characters are required' });
      return;
    }
    const userId = authTokens.consume(token, 'password_reset');
    if (!userId) {
      res.status(400).json({ error: 'This reset link is invalid or has expired' });
      return;
    }
    userStore.updatePassword(userId, hashPassword(password));
    userStore.bumpTokenVersion(userId);
    res.json({ ok: true });
  });

  router.post('/api/auth/verify-email', throttle, (req, res) => {
    const { token } = req.body as { token?: string };
    const userId = token ? authTokens.consume(token, 'verify_email') : null;
    if (!userId) {
      res.status(400).json({ error: 'This verification link is invalid or has expired' });
      return;
    }
    userStore.markEmailVerified(userId);
    res.json({ ok: true, user: userStore.getById(userId) });
  });

  router.post('/api/auth/verify-email/resend', throttle, async (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const user = userStore.getById(userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }
    if (user.emailVerified) {
      res.json({ ok: true, alreadyVerified: true });
      return;
    }
    const token = authTokens.issue(user.id, 'verify_email', VERIFY_TTL_MS);
    const link = `${appBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
    try {
      await sendEmail({
        to: user.email,
        subject: 'Verify your VIGNA email',
        text: `Confirm your email address:\n\n${link}\n\nThis link expires in 24 hours.`,
      });
    } catch (err) {
      console.error('[email] verification send failed:', err instanceof Error ? err.message : err);
    }
    res.json({ ok: true });
  });

  router.get('/api/auth/mfa/status', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    res.json({ enabled: mfa.isEnabled(userId) });
  });

  router.post('/api/auth/mfa/setup', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const user = userStore.getById(userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }
    if (mfa.isEnabled(userId)) {
      res.status(400).json({ error: 'Two-factor authentication is already enabled' });
      return;
    }
    const secret = generateTotpSecret();
    mfa.setup(userId, secret);
    res.json({ secret, otpauthUrl: otpauthUrl(user.email, secret) });
  });

  router.post('/api/auth/mfa/enable', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const code = String((req.body as { code?: string }).code ?? '');
    const secret = mfa.getPendingSecret(userId);
    if (!secret) {
      res.status(400).json({ error: 'Start two-factor setup first' });
      return;
    }
    if (!verifyTotpCode(secret, code)) {
      res.status(400).json({ error: 'Invalid authenticator code' });
      return;
    }
    const recoveryCodes = mfa.enable(userId);
    res.json({ ok: true, recoveryCodes });
  });

  router.post('/api/auth/mfa/disable', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const password = String((req.body as { password?: string }).password ?? '');
    if (!userStore.checkPassword(userId, password)) {
      res.status(400).json({ error: 'Password is incorrect' });
      return;
    }
    mfa.disable(userId);
    res.json({ ok: true });
  });

  return router;
}

