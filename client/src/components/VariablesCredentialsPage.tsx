import { useEffect, useState } from 'react';
import { Download, Eye, EyeOff, KeyRound, Plus, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import type { Credential, EnvVariable } from '@automate/shared';
import { api } from '../api';

interface VariablesCredentialsPageProps {
  credentials: Credential[];
  isAuthenticated: boolean;
  onRequestSignIn: () => void;
  onCredentialSaved: (cred: Credential) => void;
  onCredentialDeleted: (id: string) => void;
}

export function VariablesCredentialsPage({
  credentials,
  isAuthenticated,
  onRequestSignIn,
  onCredentialSaved,
  onCredentialDeleted,
}: VariablesCredentialsPageProps) {
  const [tab, setTab] = useState<'variables' | 'credentials' | 'security'>('variables');
  const [vars, setVars] = useState<EnvVariable[]>([]);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [addingVar, setAddingVar] = useState(false);
  const [importingEnv, setImportingEnv] = useState(false);
  const [envBulkText, setEnvBulkText] = useState('');
  const [varKey, setVarKey] = useState('');
  const [varValue, setVarValue] = useState('');

  const [addingCred, setAddingCred] = useState(false);
  const [credName, setCredName] = useState('');
  const [credProvider, setCredProvider] = useState('openai');
  const [credSecret, setCredSecret] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void api.listEnvVars().then(setVars).catch(() => {});
  }, []);

  const handleSaveVar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!varKey.trim()) return;
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    setError('');
    try {
      const saved = await api.setEnvVar(varKey.trim(), varValue);
      setVars((prev) =>
        [...prev.filter((v) => v.key !== saved.key), saved].sort((a, b) =>
          a.key.localeCompare(b.key)
        )
      );
      setVarKey('');
      setVarValue('');
      setAddingVar(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteVar = async (k: string) => {
    await api.deleteEnvVar(k);
    setVars((prev) => prev.filter((v) => v.key !== k));
  };

  const handleExportEnv = () => {
    const lines = vars.map((v) => `${v.key}=${JSON.stringify(v.value)}`).join('\n');
    const blob = new Blob([lines + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vigna.env';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportEnv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    setError('');
    const lines = envBulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && l.includes('='));
    try {
      const updated = [...vars];
      for (const line of lines) {
        const eqIdx = line.indexOf('=');
        const key = line
          .slice(0, eqIdx)
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, '');
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!key) continue;
        const saved = await api.setEnvVar(key, val);
        const idx = updated.findIndex((v) => v.key === saved.key);
        if (idx >= 0) updated[idx] = saved;
        else updated.push(saved);
      }
      setVars(updated.sort((a, b) => a.key.localeCompare(b.key)));
      setEnvBulkText('');
      setImportingEnv(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveCred = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!credName.trim() || !credSecret.trim()) return;
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    setError('');
    try {
      const saved = await api.createCredential({
        name: credName.trim(),
        provider: credProvider.trim() || 'custom',
        data: { apiKey: credSecret.trim() },
      });
      onCredentialSaved(saved);
      setCredName('');
      setCredSecret('');
      setAddingCred(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteCred = async (id: string) => {
    await api.deleteCredential(id);
    onCredentialDeleted(id);
  };

  return (
    <div className="vigna-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">Variables &amp; Credentials</h1>
          <p className="vigna-page__subtitle">
            Manage environment variables (`{'{{env.KEY}}'}`) and encrypted vault secrets.
          </p>
        </div>
        {tab === 'variables' ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="vigna-btn-outline"
              style={{ flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={() => setImportingEnv((v) => !v)}
            >
              <Upload size={13} />
              <span>{importingEnv ? 'Close Import' : 'Import .env'}</span>
            </button>
            <button
              type="button"
              className="vigna-btn-outline"
              style={{ flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={handleExportEnv}
              disabled={vars.length === 0}
            >
              <Download size={13} />
              <span>Export .env</span>
            </button>
            <button type="button" className="btn btn--primary" onClick={() => setAddingVar((v) => !v)}>
              {addingVar ? <X size={14} /> : <Plus size={14} />}
              <span>{addingVar ? 'Cancel' : 'Add Variable'}</span>
            </button>
          </div>
        ) : tab === 'credentials' ? (
          <button type="button" className="btn btn--primary" onClick={() => setAddingCred((v) => !v)}>
            {addingCred ? <X size={14} /> : <Plus size={14} />}
            <span>{addingCred ? 'Cancel' : 'Add Credential'}</span>
          </button>
        ) : null}
      </div>

      <div className="vigna-tabs">
        {(['variables', 'credentials', 'security'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={`vigna-tab ${tab === t ? 'is-active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'variables' ? 'Variables' : t === 'credentials' ? 'Credentials' : 'Security'}
          </button>
        ))}
      </div>

      {error && <div className="vigna-error-banner">{error}</div>}

      {tab === 'variables' && (
        <>
          {importingEnv && (
            <form className="vigna-card" style={{ marginBottom: 14 }} onSubmit={(e) => void handleImportEnv(e)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 13 }}>Bulk Import .env</strong>
                <span className="vigna-page__subtitle">Paste KEY=VALUE lines (comments starting with # are ignored)</span>
              </div>
              <textarea
                className="field-input vigna-mono"
                rows={4}
                value={envBulkText}
                onChange={(e) => setEnvBulkText(e.target.value)}
                placeholder={'API_BASE_URL=https://api.example.com\nMAX_RETRIES=3'}
                style={{ width: '100%', fontSize: 12, marginBottom: 10 }}
              />
              <button type="submit" className="btn btn--primary" disabled={!envBulkText.trim()}>
                Import Variables
              </button>
            </form>
          )}

          {addingVar && (
            <form className="vigna-card vigna-inline-form" onSubmit={(e) => void handleSaveVar(e)}>
              <input
                className="field-input"
                value={varKey}
                onChange={(e) => setVarKey(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                placeholder="VARIABLE_NAME"
                required
              />
              <input
                className="field-input"
                value={varValue}
                onChange={(e) => setVarValue(e.target.value)}
                placeholder="Value"
                required
              />
              <button type="submit" className="btn btn--primary">
                Save
              </button>
            </form>
          )}

          <div className="vigna-card vigna-table-wrap">
            <table className="vigna-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Value</th>
                  <th>Scope</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {vars.map((v) => (
                  <tr key={v.key}>
                    <td className="vigna-mono">{v.key}</td>
                    <td className="vigna-mono">
                      {revealed[v.key] ? v.value : '••••••••••••'}
                    </td>
                    <td>
                      <span className="vigna-badge-pill is-active">All</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="vigna-icon-delete"
                        onClick={() => setRevealed((r) => ({ ...r, [v.key]: !r[v.key] }))}
                        title={revealed[v.key] ? 'Hide' : 'Reveal'}
                      >
                        {revealed[v.key] ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button
                        type="button"
                        className="vigna-icon-delete"
                        onClick={() => void handleDeleteVar(v.key)}
                        title="Delete variable"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
                {vars.length === 0 && (
                  <tr>
                    <td colSpan={4} className="vigna-table-empty">
                      No environment variables yet. Click "+ Add Variable" to create one.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'credentials' && (
        <>
          {addingCred && (
            <form className="vigna-card vigna-inline-form" onSubmit={(e) => void handleSaveCred(e)}>
              <input
                className="field-input"
                value={credName}
                onChange={(e) => setCredName(e.target.value)}
                placeholder="Credential label (e.g. Prod Stripe)"
                required
              />
              <input
                className="field-input"
                value={credProvider}
                onChange={(e) => setCredProvider(e.target.value)}
                placeholder="Provider (e.g. stripe, openai)"
                required
              />
              <input
                type="password"
                className="field-input"
                value={credSecret}
                onChange={(e) => setCredSecret(e.target.value)}
                placeholder="API Key / Secret"
                required
              />
              <button type="submit" className="btn btn--primary">
                Save to Vault
              </button>
            </form>
          )}

          <div className="vigna-card vigna-table-wrap">
            <table className="vigna-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Provider</th>
                  <th>Secret</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {credentials.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                        <KeyRound size={13} style={{ color: '#10b981' }} />
                        {c.name}
                      </span>
                    </td>
                    <td>
                      <span className="vigna-badge-pill">{c.provider}</span>
                    </td>
                    <td className="vigna-mono">••••••••••••</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="vigna-icon-delete"
                        onClick={() => void handleDeleteCred(c.id)}
                        title="Delete credential"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
                {credentials.length === 0 && (
                  <tr>
                    <td colSpan={4} className="vigna-table-empty">
                      No saved credentials yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'security' && (
        <div className="vigna-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="vigna-ai-avatar">
              <ShieldCheck size={18} />
            </div>
            <div>
              <strong style={{ fontSize: 14 }}>Encrypted Vault &amp; Tenant Isolation</strong>
              <p className="vigna-page__subtitle">
                Credentials are AES-encrypted at rest, scrubbed from workflow exports, and scoped to your account or workspace.
              </p>
            </div>
          </div>
          {!isAuthenticated && (
            <button type="button" className="btn btn--primary" onClick={onRequestSignIn}>
              Sign In
            </button>
          )}
        </div>
      )}
    </div>
  );
}
