import { Router, type Request, type RequestHandler, type Response } from 'express';
import crypto from 'node:crypto';
import { getRequestUserId, requireUserId } from '../http/requestAuth.js';
import { signToken } from '../auth.js';
import { appBaseUrl } from '../email.js';
import type { RouteDeps } from './deps.js';

interface OAuthProviderConfig {
  clientIdEnv: string;
  clientSecretEnv: string;
  authUrl: string;
  tokenUrl: string;
  scope: string;
  credProvider: string;
  tokenField: string;
}

const OAUTH_CONFIG: Record<string, OAuthProviderConfig> = {
  google: {
    clientIdEnv: 'OAUTH_GOOGLE_CLIENT_ID',
    clientSecretEnv: 'OAUTH_GOOGLE_CLIENT_SECRET',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope:
      'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/gmail.send',
    credProvider: 'google-sheets',
    tokenField: 'accessToken',
  },
  github: {
    clientIdEnv: 'OAUTH_GITHUB_CLIENT_ID',
    clientSecretEnv: 'OAUTH_GITHUB_CLIENT_SECRET',
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'repo',
    credProvider: 'github',
    tokenField: 'token',
  },
  slack: {
    clientIdEnv: 'OAUTH_SLACK_CLIENT_ID',
    clientSecretEnv: 'OAUTH_SLACK_CLIENT_SECRET',
    authUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scope: 'incoming-webhook,chat:write',
    credProvider: 'slack',
    tokenField: 'webhookUrl',
  },
};

function callbackUrl(req: Request): string {
  if (process.env.APP_URL?.trim() || process.env.NODE_ENV === 'production') {
    return `${appBaseUrl().replace(/\/+$/, '')}/api/oauth/${req.params.provider}/callback`;
  }
  return `${req.protocol}://${req.get('host')}/api/oauth/${req.params.provider}/callback`;
}

function oauthStateSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') throw new Error('AUTH_SECRET must be set');
    return 'automate-dev-secret-change-in-prod';
  }
  return secret;
}

function createOAuthState(provider: string, userId: string): string {
  const payload = Buffer.from(JSON.stringify({
    provider,
    userId,
    nonce: crypto.randomBytes(16).toString('base64url'),
    exp: Date.now() + 10 * 60 * 1000,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', oauthStateSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOAuthState(state: string, provider: string): string | undefined {
  const [payload, sig] = state.split('.');
  if (!payload || !sig) return undefined;
  const expected = crypto.createHmac('sha256', oauthStateSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      provider?: string;
      userId?: string;
      exp?: number;
    };
    if (parsed.provider !== provider || !parsed.userId || !parsed.exp) return undefined;
    if (Date.now() > parsed.exp) return undefined;
    return parsed.userId;
  } catch {
    return undefined;
  }
}

export function authRoutes(
  { userStore, credentialsStore, authTokens, mfa, sendEmail }: RouteDeps,
  options: { authRateLimiter?: RequestHandler } = {}
): Router {
  const router = Router();
  const throttle: RequestHandler =
    options.authRateLimiter ?? ((_req, _res, next) => next());

  router.post('/api/auth/register', throttle, async (req: Request, res: Response) => {
    try {
      const { email, name, password } = req.body as {
        email?: string;
        name?: string;
        password?: string;
      };
      if (!email || !password || password.length < 8) {
        res.status(400).json({ error: 'Valid email and password (8+ chars) are required' });
        return;
      }
      const result = userStore.register(email, name || '', password);
      const token = authTokens.issue(result.user.id, 'verify_email', 24 * 60 * 60 * 1000);
      const link = `${appBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
      try {
        await sendEmail({
          to: result.user.email,
          subject: 'Verify your VIGNA email',
          text: `Confirm your email address:\n\n${link}\n\nThis link expires in 24 hours.`,
        });
      } catch (err) {
        console.error('[email] verification send failed:', err instanceof Error ? err.message : err);
      }
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/auth/login', throttle, (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required' });
        return;
      }
      const result = userStore.login(email, password);
      if (mfa.isEnabled(result.user.id)) {
        const code = String((req.body as { code?: string }).code ?? '');
        if (!code) {
          res.status(401).json({ error: 'Authenticator code required', mfaRequired: true });
          return;
        }
        if (!mfa.verify(result.user.id, code)) {
          res.status(401).json({ error: 'Invalid authenticator code', mfaRequired: true });
          return;
        }
      }
      res.json(result);
    } catch (err) {
      res.status(401).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/auth/me', (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    const user = userStore.getById(userId);
    if (!user) {
      res.status(401).json({ error: 'User not found' });
      return;
    }
    res.json({ user });
  });

  router.post('/api/auth/logout-all', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const version = userStore.bumpTokenVersion(userId);
    res.json({ token: signToken(userId, version) });
  });

  router.get('/api/oauth/providers', (_req, res) => {
    res.json(
      Object.entries(OAUTH_CONFIG).map(([id, cfg]) => ({
        id,
        configured: Boolean(process.env[cfg.clientIdEnv] && process.env[cfg.clientSecretEnv]),
        clientIdEnv: cfg.clientIdEnv,
        clientSecretEnv: cfg.clientSecretEnv,
      }))
    );
  });

  router.get('/api/oauth/:provider/start', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const cfg = OAUTH_CONFIG[req.params.provider];
    if (!cfg) {
      res.status(404).send('Unknown OAuth provider');
      return;
    }
    const clientId = process.env[cfg.clientIdEnv];
    if (!clientId) {
      res
        .status(400)
        .send(
          `<h2>OAuth not configured for ${req.params.provider}</h2><p>Set <code>${cfg.clientIdEnv}</code> and <code>${cfg.clientSecretEnv}</code> in your server environment, then try again.</p>`
        );
      return;
    }
    const url = new URL(cfg.authUrl);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', callbackUrl(req));
    url.searchParams.set('scope', cfg.scope);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', createOAuthState(req.params.provider, userId));
    res.redirect(url.toString());
  });

  router.get('/api/oauth/:provider/callback', async (req, res) => {
    const cfg = OAUTH_CONFIG[req.params.provider];
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const userId = cfg && verifyOAuthState(state, req.params.provider);
    if (!cfg || !code || !userId) {
      res.status(400).send('Invalid OAuth callback');
      return;
    }
    const tokenRes = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: process.env[cfg.clientIdEnv] || '',
        client_secret: process.env[cfg.clientSecretEnv] || '',
        code,
        redirect_uri: callbackUrl(req),
        grant_type: 'authorization_code',
      }).toString(),
    });
    const data = (await tokenRes.json()) as {
      access_token?: string;
      incoming_webhook?: { url?: string };
    };
    const tokenVal = data.incoming_webhook?.url || data.access_token;
    if (!tokenVal) {
      res.status(400).send('Failed to obtain access token from OAuth provider');
      return;
    }
    await credentialsStore.save({
      name: `${req.params.provider} (OAuth)`,
      provider: cfg.credProvider,
      data: { [cfg.tokenField]: tokenVal },
      userId,
    });
    res.send('<script>window.close();</script><p>Connected! You can close this window.</p>');
  });

  return router;
}
