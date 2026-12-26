import crypto from 'node:crypto';

const PREFIX = 'enc:v1:';

export function deriveKey(secretOverride?: string): Buffer {
  const isProduction = process.env.NODE_ENV === 'production';
  // In production the data-encryption key must be independent of the token
  // signing secret, so rotating AUTH_SECRET never orphans stored secrets.
  const secret =
    secretOverride ?? process.env.MASTER_KEY ?? (isProduction ? undefined : process.env.AUTH_SECRET);

  if (!secret) {
    if (isProduction) {
      throw new Error('MASTER_KEY must be set in production');
    }
    return crypto
      .createHash('sha256')
      .update('automate-dev-master-key-change-in-prod')
      .digest();
  }
  if (
    isProduction &&
    /change-me|default-key|example|placeholder/i.test(secret)
  ) {
    throw new Error('MASTER_KEY must be a unique production secret');
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptSecret(plaintext: string, secretOverride?: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secretOverride), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(stored: string, secretOverride?: string): string {
  if (!stored.startsWith(PREFIX)) {
    throw new Error('Secret is not encrypted: missing enc:v1: prefix');
  }
  const parts = stored.slice(PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Corrupted encrypted secret format');
  }
  const [ivB64, tagB64, dataB64] = parts;
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      deriveKey(secretOverride),
      Buffer.from(ivB64, 'base64')
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch (err) {
    throw new Error(
      `Failed to decrypt secret: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export function redactRecord(data: Record<string, string>): Record<string, string> {
  const redacted: Record<string, string> = {};
  for (const key of Object.keys(data)) {
    redacted[key] = '••••••••';
  }
  return redacted;
}

const SENSITIVE_KEY_RE = /(apiKey|token|secret|password|authorization|auth_token|access_token|botToken|authToken|accessToken)/i;

export function redactSecretsDeep(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSecretsDeep(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k) && v !== undefined && v !== null && v !== '') {
        out[k] = '••••••••';
      } else {
        out[k] = redactSecretsDeep(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}
