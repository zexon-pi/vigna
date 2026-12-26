import { useEffect, useState } from 'react';
import { api } from '../api';

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        background: '#0b0d12',
        color: '#e8ecf3',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 420,
          background: '#12151d',
          border: '1px solid #242a36',
          borderRadius: 14,
          padding: 24,
        }}
      >
        <h1 style={{ fontSize: 20, margin: '0 0 16px' }}>{title}</h1>
        {children}
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await api.confirmPasswordReset(token, password);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <Shell title="Reset Password">
        <p>This link is missing its token. Request a new reset email from the sign-in screen.</p>
        <a className="link-btn" href="/">
          Back to VIGNA
        </a>
      </Shell>
    );
  }

  return (
    <Shell title="Choose a new password">
      {done ? (
        <>
          <p>Your password has been changed, and every other session was signed out.</p>
          <a className="btn btn--primary" href="/">
            Sign in
          </a>
        </>
      ) : (
        <form className="plugin-form" onSubmit={submit}>
          <div>
            <label className="field-label">New password</label>
            <input
              type="password"
              required
              minLength={8}
              autoFocus
              className="field-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="8+ characters"
            />
          </div>
          <div>
            <label className="field-label">Confirm password</label>
            <input
              type="password"
              required
              minLength={8}
              className="field-input"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          {error && <div className="exec-error">{error}</div>}
          <button type="submit" className="btn btn--primary" disabled={loading}>
            {loading ? 'Saving...' : 'Set new password'}
          </button>
        </form>
      )}
    </Shell>
  );
}

export function VerifyEmailPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [state, setState] = useState<'working' | 'done' | 'error'>('working');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setState('error');
      setMessage('This verification link is missing its token.');
      return;
    }
    let cancelled = false;
    api
      .verifyEmail(token)
      .then(() => {
        if (!cancelled) setState('done');
      })
      .catch((err) => {
        if (cancelled) return;
        setState('error');
        setMessage(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <Shell title="Verify your email">
      {state === 'working' && <p>Checking your link…</p>}
      {state === 'done' && (
        <>
          <p>Your email address is verified.</p>
          <a className="btn btn--primary" href="/">
            Back to VIGNA
          </a>
        </>
      )}
      {state === 'error' && (
        <>
          <div className="exec-error">{message}</div>
          <p>Sign in and use “Resend verification” to get a fresh link.</p>
          <a className="link-btn" href="/">
            Back to VIGNA
          </a>
        </>
      )}
    </Shell>
  );
}
