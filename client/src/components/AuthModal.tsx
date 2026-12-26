import { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, LogIn, ShieldCheck, Sparkles, UserPlus, Workflow, X, Zap } from 'lucide-react';
import type { User } from '@automate/shared';
import { api, ApiError, setAuthToken } from '../api';
import { WorkflowCanvasBackground } from './WorkflowCanvasBackground';

interface AuthModalProps {
  onSuccess: (user: User) => void;
  onClose: () => void;
  standalone?: boolean;
}

const HERO_PHRASES = [
  'Automate webhooks & Slack alerts in seconds.',
  'Orchestrate 34+ AI models with live traces.',
  'Run local Ollama or NVIDIA NIM workflows.',
  'Ship production automations with AES-256 vault.',
];

export function AuthModal({ onSuccess, onClose, standalone = false }: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(true);
  const [healthState, setHealthState] = useState<'checking' | 'healthy-ai' | 'healthy-auth' | 'down'>('checking');
  const [authSuccess, setAuthSuccess] = useState(false);
  const [phraseIdx, setPhraseIdx] = useState(0);

  useEffect(() => {
    if (!standalone) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    const id = window.setInterval(() => {
      setPhraseIdx((i) => (i + 1) % HERO_PHRASES.length);
    }, 2800);
    return () => window.clearInterval(id);
  }, [standalone]);

  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem('vigna:last-email');
      if (savedEmail) setEmail(savedEmail);
    } catch {
      // ignore storage errors
    }
    void api.getGoogleAuthStatus()
      .then(({ configured }) => setGoogleConfigured(configured))
      .catch(() => setGoogleConfigured(false));
    if (standalone) {
      void (async () => {
        try {
          const healthRes = await fetch('/api/health');
          if (!healthRes.ok) {
            setHealthState('down');
            return;
          }
          const healthJson = (await healthRes.json()) as { ok?: boolean };
          if (!healthJson.ok) {
            setHealthState('down');
            return;
          }
          const ai = await api.getAiStatus().catch(() => null);
          setHealthState(ai && (ai.reachable || ai.hasCloudFallback) ? 'healthy-ai' : 'healthy-auth');
        } catch {
          setHealthState('down');
        }
      })();
    }
  }, [standalone]);

  const passwordStrength = useMemo(() => {
    if (!password) return { score: 0, label: '', color: '#4b5563' };
    let score = 0;
    if (password.length >= 8) score += 1;
    if (password.length >= 12) score += 1;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
    if (/\d/.test(password) && /[^a-zA-Z0-9]/.test(password)) score += 1;
    const labels = ['Too short', 'Weak', 'Fair', 'Strong', 'Rock Solid'];
    const colors = ['#f87171', '#f87171', '#facc15', '#45d6a0', '#c9ff3c'];
    return { score: Math.max(1, score), label: labels[score], color: colors[score] };
  }, [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (resetting) {
        await api.requestPasswordReset(email);
        setResetSent(true);
        return;
      }
      const res =
        mode === 'register'
          ? await api.register(email, name, password)
          : await api.login(email, password, code.trim() || undefined);
      try {
        if (rememberEmail && email.trim()) {
          localStorage.setItem('vigna:last-email', email.trim());
        } else {
          localStorage.removeItem('vigna:last-email');
        }
      } catch {
        // ignore storage errors
      }
      setAuthToken(res.token);
      if (standalone) {
        setAuthSuccess(true);
        window.setTimeout(() => onSuccess(res.user), 240);
      } else {
        onSuccess(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError && err.mfaRequired) {
        setMfaRequired(true);
        setError(code ? 'That code was not accepted. Try the next one.' : 'Enter your authenticator code.');
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const title = resetting
    ? 'Reset Password'
    : mfaRequired
      ? 'Two-Factor Code'
      : mode === 'login'
        ? 'Sign In'
        : 'Create Account';

  if (standalone) {
    return (
      <div className="vigna-auth-gate">
        <WorkflowCanvasBackground intensity={0.62} />
        <div className={`vigna-auth-shell ${authSuccess ? 'is-exiting' : ''}`}>
          <div className="vigna-auth-hero">
            <div className="vigna-auth-brand">
              <span className="vigna-auth-logo">
                <Zap size={16} />
              </span>
              <strong>VIGNA</strong>
              <span className="vigna-auth-ver">AI AUTOMATION OS</span>
            </div>
            <h1>Build, trace &amp; ship intelligent workflows.</h1>
            <div className="vigna-auth-ticker" aria-live="polite">
              <span key={phraseIdx} className="vigna-auth-ticker__text">
                {HERO_PHRASES[phraseIdx]}
              </span>
              <span className="vigna-auth-cursor" aria-hidden="true">|</span>
            </div>
            <p>
              Visual orchestration with real-time execution traces, encrypted credentials, and 34+ AI providers.
            </p>
            <div className="vigna-auth-features">
              <div className="vigna-auth-feat" style={{ animationDelay: '0.06s' }}>
                <Workflow size={15} style={{ color: '#c9ff3c' }} />
                <span>Visual Node Canvas &amp; Live Wire Inspector</span>
              </div>
              <div className="vigna-auth-feat" style={{ animationDelay: '0.14s' }}>
                <Sparkles size={15} style={{ color: '#45d6a0' }} />
                <span>Vigna AI Builder &amp; Local Ollama Support</span>
              </div>
              <div className="vigna-auth-feat" style={{ animationDelay: '0.22s' }}>
                <ShieldCheck size={15} style={{ color: '#c9ff3c' }} />
                <span>AES-256 Vault, SSRF Guard &amp; 541 Integrations</span>
              </div>
            </div>
            <div className="vigna-auth-pipeline" aria-hidden="true">
              <span className="vigna-auth-chip is-lime is-seq-1">Trigger</span>
              <span className="vigna-auth-wire"><span className="vigna-auth-pulse" /></span>
              <span className="vigna-auth-chip is-mint is-seq-2">Vigna AI</span>
              <span className="vigna-auth-wire"><span className="vigna-auth-pulse is-delay" /></span>
              <span className="vigna-auth-chip is-seq-3">Deliver</span>
            </div>
            <div className="vigna-auth-live-pill">
              <span
                className={`pulse-dot ${
                  healthState === 'healthy-ai'
                    ? 'pulse-dot--lime'
                    : healthState === 'down'
                      ? 'pulse-dot--err'
                      : 'pulse-dot--mint'
                }`}
              />
              <span>
                {healthState === 'healthy-ai'
                  ? 'API Healthy · Vigna AI Ready'
                  : healthState === 'healthy-auth'
                    ? 'API Healthy · Auth Ready'
                    : healthState === 'checking'
                      ? 'Checking backend health...'
                      : 'Backend Unreachable'}
              </span>
            </div>
          </div>

          <div
            className="vigna-auth-panel"
            onMouseMove={(e) => {
              const el = e.currentTarget;
              const rect = el.getBoundingClientRect();
              const nx = (e.clientX - rect.left) / rect.width - 0.5;
              const ny = (e.clientY - rect.top) / rect.height - 0.5;
              el.style.setProperty('--rx', `${(-ny * 5).toFixed(2)}deg`);
              el.style.setProperty('--ry', `${(nx * 5).toFixed(2)}deg`);
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.setProperty('--rx', '0deg');
              e.currentTarget.style.setProperty('--ry', '0deg');
            }}
          >
            {!resetting && !mfaRequired && (
              <div className="pulse-segmented" style={{ width: '100%', marginBottom: 18 }}>
                <button
                  type="button"
                  className={`pulse-segmented__btn ${mode === 'login' ? 'is-active' : ''}`}
                  style={{ flex: 1, padding: '8px 12px' }}
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className={`pulse-segmented__btn ${mode === 'register' ? 'is-active' : ''}`}
                  style={{ flex: 1, padding: '8px 12px' }}
                  onClick={() => {
                    setMode('register');
                    setError('');
                  }}
                >
                  Create Account
                </button>
              </div>
            )}

            <h2 style={{ margin: '0 0 4px', fontSize: 20, color: '#f3f6f4' }}>{title}</h2>
            <p style={{ margin: '0 0 18px', fontSize: 12, color: '#9ca6a0' }}>
              {resetting
                ? 'Enter your email to receive a password reset link.'
                : mfaRequired
                  ? 'Enter the 6-digit code from your authenticator app.'
                  : mode === 'login'
                    ? 'Welcome back. Sign in to access your workflows.'
                    : 'Create your account to start automating in seconds.'}
            </p>

            {resetSent ? (
              <div className="vigna-auth-form">
                <p style={{ fontSize: 13, color: '#d1d9d4', margin: 0 }}>
                  If an account exists for <strong>{email}</strong>, a reset link is on its way (expires in 30 minutes).
                </p>
                <button
                  type="button"
                  className="btn btn--primary canvas-exec-btn"
                  style={{ width: '100%', justifyContent: 'center', height: 40 }}
                  onClick={() => {
                    setResetting(false);
                    setResetSent(false);
                  }}
                >
                  Back to Sign In
                </button>
              </div>
            ) : (
              <form key={`${mode}-${resetting}-${mfaRequired}`} className="vigna-auth-form vigna-auth-form--enter" onSubmit={handleSubmit}>
                {!resetting && !mfaRequired && googleConfigured && (
                  <>
                    <button
                      type="button"
                      className="google-signin-btn"
                      style={{ height: 40 }}
                      onClick={() => {
                        window.location.assign('/api/auth/google/start');
                      }}
                    >
                      <span className="google-signin-icon" aria-hidden="true">G</span>
                      Continue with Google
                    </button>
                    <div className="auth-divider"><span>or</span></div>
                  </>
                )}

                {mode === 'register' && !resetting && (
                  <label className="vigna-auth-field">
                    <span>Full Name</span>
                    <input
                      className="field-input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Alex Johnson"
                    />
                  </label>
                )}

                <label className="vigna-auth-field">
                  <span>Email Address</span>
                  <input
                    type="email"
                    required
                    className="field-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                  />
                </label>

                {!resetting && (
                  <label className="vigna-auth-field">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>Password</span>
                      {capsLockOn && (
                        <span style={{ fontSize: 11, color: '#facc15', fontWeight: 600 }}>
                          Caps Lock is ON
                        </span>
                      )}
                    </div>
                    <div className="vigna-auth-pw-wrap">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        className="field-input"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyUp={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                        onKeyDown={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                        placeholder="Minimum 8 characters"
                      />
                      <button
                        type="button"
                        className="vigna-auth-eye"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                    {mode === 'register' && password.length > 0 && (
                      <div className="vigna-pw-meter">
                        <div className="vigna-pw-meter__bars">
                          {[1, 2, 3, 4].map((lvl) => (
                            <span
                              key={lvl}
                              className="vigna-pw-meter__seg"
                              style={{
                                background:
                                  passwordStrength.score >= lvl
                                    ? passwordStrength.color
                                    : 'rgba(255, 255, 255, 0.08)',
                              }}
                            />
                          ))}
                        </div>
                        <span style={{ fontSize: 11, color: passwordStrength.color }}>
                          {passwordStrength.label}
                        </span>
                      </div>
                    )}
                  </label>
                )}

                {!resetting && !mfaRequired && (
                  <label className="vigna-auth-remember">
                    <input
                      type="checkbox"
                      checked={rememberEmail}
                      onChange={(e) => setRememberEmail(e.target.checked)}
                    />
                    <span>Remember my email on this device</span>
                  </label>
                )}

                {mfaRequired && !resetting && (
                  <label className="vigna-auth-field">
                    <span>Authenticator Code</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      autoFocus
                      className="field-input"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="6-digit code"
                    />
                  </label>
                )}

                {error && <div className="vigna-error-banner">{error}</div>}

                <button
                  type="submit"
                  className="btn btn--primary canvas-exec-btn"
                  disabled={loading || authSuccess}
                  style={{ width: '100%', justifyContent: 'center', height: 42, fontSize: 13 }}
                >
                  {authSuccess
                    ? 'Authenticated · Opening Workspace...'
                    : loading
                      ? 'Please wait...'
                      : resetting
                        ? 'Send Reset Link'
                        : mfaRequired
                          ? 'Verify Code'
                          : mode === 'login'
                            ? 'Sign In to Workspace'
                            : 'Create Account'}
                </button>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      if (mfaRequired) {
                        setMfaRequired(false);
                        setCode('');
                        setError('');
                        return;
                      }
                      setResetting(!resetting);
                      setError('');
                    }}
                  >
                    {mfaRequired ? 'Back' : resetting ? 'Back to Sign In' : mode === 'login' ? 'Forgot password?' : ''}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="quick-add-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            {mode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
            <span>{title}</span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          {resetSent ? (
            <div className="plugin-form">
              <p>
                If an account exists for <strong>{email}</strong>, a reset link is on its
                way. It expires in 30 minutes.
              </p>
              <div className="kv-footer">
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setResetting(false);
                    setResetSent(false);
                  }}
                >
                  Back to sign in
                </button>
                <button type="button" className="btn btn--primary" onClick={onClose}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form className="plugin-form" onSubmit={handleSubmit}>
              {!resetting && !mfaRequired && googleConfigured && (
                <>
                  <button
                    type="button"
                    className="google-signin-btn"
                    onClick={() => {
                      window.location.assign('/api/auth/google/start');
                    }}
                  >
                    <span className="google-signin-icon" aria-hidden="true">G</span>
                    Continue with Google
                  </button>
                  <div className="auth-divider"><span>or</span></div>
                </>
              )}
              {mode === 'register' && !resetting && (
                <div>
                  <label className="field-label">Name</label>
                  <input
                    className="field-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                  />
                </div>
              )}
              <div>
                <label className="field-label">Email</label>
                <input
                  type="email"
                  required
                  className="field-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@startup.com"
                />
              </div>
              {!resetting && (
                <div>
                  <label className="field-label">Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    className="field-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="8+ characters"
                  />
                </div>
              )}
              {mfaRequired && !resetting && (
                <div>
                  <label className="field-label">Authenticator code</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    autoFocus
                    className="field-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="6-digit code or recovery code"
                  />
                </div>
              )}

              {error && <div className="exec-error">{error}</div>}

              <div className="kv-footer">
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    if (mfaRequired) {
                      setMfaRequired(false);
                      setCode('');
                      setError('');
                      return;
                    }
                    setResetting(!resetting);
                    setError('');
                  }}
                >
                  {mfaRequired
                    ? 'Back'
                    : resetting
                      ? 'Back to sign in'
                      : mode === 'login'
                        ? 'Forgot password?'
                        : 'Already have an account? Sign in'}
                </button>
                {!resetting && !mfaRequired && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setMode(mode === 'login' ? 'register' : 'login');
                      setError('');
                    }}
                  >
                    {mode === 'login' ? 'Create account' : 'Sign in'}
                  </button>
                )}
                <button type="submit" className="btn btn--primary" disabled={loading}>
                  {loading
                    ? 'Please wait...'
                    : resetting
                      ? 'Send reset link'
                      : mode === 'login'
                        ? 'Sign In'
                        : 'Sign Up'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
