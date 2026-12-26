import { useEffect, useState } from 'react';
import { ExternalLink, KeyRound, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type { Credential } from '@automate/shared';
import { api } from '../api';

interface CredentialsModalProps {
  credentials: Credential[];
  isAuthenticated: boolean;
  onClose: () => void;
  onRequestSignIn: () => void;
  onCreate: (cred: Omit<Credential, 'id' | 'createdAt'>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
}

const PROVIDERS = [
  { id: 'gemini', label: 'Google Gemini', keyField: 'apiKey', keyLabel: 'Gemini API Key' },
  { id: 'anthropic', label: 'Anthropic Claude', keyField: 'apiKey', keyLabel: 'Anthropic API Key' },
  { id: 'openai', label: 'OpenAI / ChatGPT', keyField: 'apiKey', keyLabel: 'OpenAI API Key' },
  { id: 'discord', label: 'Discord Webhook', keyField: 'webhookUrl', keyLabel: 'Webhook URL' },
  { id: 'slack', label: 'Slack Webhook', keyField: 'webhookUrl', keyLabel: 'Webhook URL' },
  { id: 'github', label: 'GitHub Token', keyField: 'token', keyLabel: 'Personal Access Token' },
  { id: 'telegram', label: 'Telegram Bot', keyField: 'botToken', keyLabel: 'Bot Token' },
  { id: 'notion', label: 'Notion', keyField: 'token', keyLabel: 'Integration Token' },
];

export function CredentialsModal({
  credentials,
  isAuthenticated,
  onClose,
  onRequestSignIn,
  onCreate,
  onDelete,
  onRefresh,
}: CredentialsModalProps) {
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('gemini');
  const [secretValue, setSecretValue] = useState('');
  const [oauthProviders, setOauthProviders] = useState<
    Array<{ id: string; configured: boolean; clientIdEnv: string; clientSecretEnv: string }>
  >([]);
  const [oauthError, setOauthError] = useState('');
  const [oauthHelpProvider, setOauthHelpProvider] = useState<string | null>(null);
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [rotateValue, setRotateValue] = useState('');

  useEffect(() => {
    void api.listOAuthProviders().then(setOauthProviders).catch(() => {});
  }, []);

  const selectedProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];
  const googleOAuth = oauthProviders.find((p) => p.id === 'google');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !secretValue.trim()) return;
    await onCreate({
      name: name.trim(),
      provider,
      data: { [selectedProvider.keyField]: secretValue.trim() },
    });
    setName('');
    setSecretValue('');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            <KeyRound size={18} />
            <span>Credentials Vault</span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          <div className="oauth-bar">
            <span className="field-label" style={{ marginBottom: 0 }}>
              One-Click OAuth Connect:
            </span>
            {oauthProviders.map((op) => (
              <button
                key={op.id}
                type="button"
                className="btn btn--ghost"
                title={
                  !op.configured
                    ? `Configure ${op.clientIdEnv} and its client secret on the server`
                    : isAuthenticated
                      ? `Connect with ${op.id}`
                      : `Sign in to VIGNA before connecting ${op.id}`
                }
                aria-expanded={oauthHelpProvider === op.id}
                onClick={() => {
                  setOauthError('');
                  if (!op.configured) {
                    setOauthHelpProvider((current) => current === op.id ? null : op.id);
                    return;
                  }
                  if (!isAuthenticated) {
                    onRequestSignIn();
                    return;
                  }
                  const popup = window.open(
                    `/api/oauth/${op.id}/start`,
                    `oauth-${op.id}`,
                    'width=560,height=680'
                  );
                  if (!popup) {
                    setOauthError('Allow pop-ups for this app to finish connecting your account.');
                    return;
                  }
                  const timer = setInterval(() => {
                    if (popup.closed) {
                      clearInterval(timer);
                      void onRefresh?.();
                    }
                  }, 600);
                }}
              >
                <ExternalLink size={12} /> {!op.configured ? `Set up ${op.id.charAt(0).toUpperCase() + op.id.slice(1)}` : !isAuthenticated ? `Sign in to connect ${op.id}` : `Connect ${op.id.charAt(0).toUpperCase() + op.id.slice(1)}`}
              </button>
            ))}
            {googleOAuth && !googleOAuth.configured && (
              <p className="oauth-setup-note">Google Connect needs OAuth setup on the VIGNA server. Click <strong>Set up Google</strong> for the steps.</p>
            )}
            {googleOAuth?.configured && !isAuthenticated && (
              <p className="oauth-setup-note">Sign in to VIGNA first; then connect your Google account here.</p>
            )}
          </div>
          {oauthHelpProvider && (() => {
            const setup = oauthProviders.find((p) => p.id === oauthHelpProvider);
            if (!setup) return null;
            return (
              <div className="oauth-setup-instructions" role="status">
                {setup.id === 'google' ? (
                  <>
                    <strong>Enable Google Connect</strong>
                    <ol>
                      <li>Create a Google OAuth client for a Web application in Google Cloud.</li>
                      <li>Add this authorized redirect URI: <code>{window.location.origin}/api/oauth/google/callback</code></li>
                      <li>Set <code>{setup.clientIdEnv}</code> and <code>{setup.clientSecretEnv}</code> in the server <code>.env</code>, then restart VIGNA.</li>
                      <li>Sign in to VIGNA and click <strong>Connect Google</strong>.</li>
                    </ol>
                    <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Open Google Cloud credentials <ExternalLink size={12} /></a>
                  </>
                ) : (
                  <span>Set <code>{setup.clientIdEnv}</code> and <code>{setup.clientSecretEnv}</code> in the server <code>.env</code>, then restart VIGNA.</span>
                )}
              </div>
            );
          })()}
          {oauthError && <div className="error-banner">{oauthError}</div>}

          <form className="cred-form" onSubmit={handleSubmit}>
            <div className="cred-form__grid">
              <div>
                <label className="field-label">Credential Name</label>
                <input
                  className="field-input"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. My Gemini Key"
                />
              </div>
              <div>
                <label className="field-label">Service / Model</label>
                <select
                  className="field-input"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                >
                  {PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">{selectedProvider.keyLabel}</label>
                <input
                  type="password"
                  className="field-input"
                  required
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  placeholder="Paste secret..."
                />
              </div>
            </div>
            <div className="plugin-form__footer">
              <button type="submit" className="btn btn--primary">
                <Plus size={14} /> Save Credential
              </button>
            </div>
          </form>

          <div className="cred-list">
            {credentials.length === 0 ? (
              <div className="panel-empty">
                No saved credentials yet. Add an API key above and reuse it across any workflow.
              </div>
            ) : (
              credentials.map((c) => {
                const prov = PROVIDERS.find((p) => p.id === c.provider) ?? PROVIDERS[0];
                return (
                <div key={c.id} className="cred-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div className="cred-row__name">{c.name}</div>
                      <div className="cred-row__meta">
                        {c.provider} · saved {new Date(c.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        title="Rotate secret"
                        onClick={() => {
                          setRotatingId((cur) => (cur === c.id ? null : c.id));
                          setRotateValue('');
                        }}
                      >
                        <RefreshCw size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger"
                        onClick={() => void onDelete(c.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  {rotatingId === c.id && (
                    <form
                      style={{ display: 'flex', gap: 6, marginTop: 8 }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!rotateValue.trim()) return;
                        await api.rotateCredential(c.id, { [prov.keyField]: rotateValue.trim() }, c.name);
                        setRotatingId(null);
                        setRotateValue('');
                        await onRefresh?.();
                      }}
                    >
                      <input
                        type="password"
                        className="field-input"
                        autoFocus
                        value={rotateValue}
                        onChange={(e) => setRotateValue(e.target.value)}
                        placeholder={`New ${prov.keyLabel}`}
                      />
                      <button type="submit" className="btn btn--primary">Rotate</button>
                    </form>
                  )}
                </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
