import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, KeyRound, LoaderCircle, RefreshCw, Send, X } from 'lucide-react';
import type { Credential } from '@automate/shared';
import {
  AI_MODEL_PROVIDERS,
  AI_SHOWCASE_MODELS,
  formatModelContext,
  providerLogoUrl,
  type AiModelShowcaseItem,
  type AiProviderId,
} from '../aiModelCatalog';
import { api } from '../api';

interface AiModelsPageProps {
  isAuthenticated: boolean;
  onRequestSignIn: () => void;
  onCredentialSaved: (credential: Credential) => void;
}

function ProviderLogo({ id, name, size }: { id: AiProviderId; name: string; size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        style={{
          width: size,
          height: size,
          borderRadius: 7,
          background: 'rgba(16, 185, 129, 0.16)',
          color: '#10b981',
          display: 'grid',
          placeItems: 'center',
          fontSize: Math.round(size * 0.45),
          fontWeight: 700,
          flexShrink: 0,
        }}
      >
        {(name[0] || 'A').toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={providerLogoUrl(id)}
      alt={name}
      width={size}
      height={size}
      style={{ borderRadius: 7, flexShrink: 0 }}
      onError={() => setFailed(true)}
    />
  );
}

export function AiModelsPage({
  isAuthenticated,
  onRequestSignIn,
  onCredentialSaved,
}: AiModelsPageProps) {
  const [selectedProviderId, setSelectedProviderId] = useState<AiProviderId>('gemini');
  const [providerCredentials, setProviderCredentials] = useState<
    Partial<Record<AiProviderId, { id: string; name: string }>>
  >({});
  const [modelsByProvider, setModelsByProvider] = useState<
    Partial<Record<AiProviderId, AiModelShowcaseItem[]>>
  >({});
  const [aiStatus, setAiStatus] = useState<{
    defaultModel: string;
    models: Array<{ alias: string; name: string; freeTier: boolean }>;
    configuredProvider: string | null;
    hasCloudFallback: boolean;
    installedModels?: string[];
  } | null>(null);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [routingEnabled, setRoutingEnabled] = useState(true);
  const [fallbackModel, setFallbackModel] = useState('vigna-core');

  const [selectedModelId, setSelectedModelId] = useState('');
  const [modelSearch, setModelSearch] = useState('');
  const [chatPrompt, setChatPrompt] = useState('');
  const [chatReply, setChatReply] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [connectionState, setConnectionState] = useState<
    Partial<Record<AiProviderId, { status: 'healthy' | 'error'; latencyMs?: number; message?: string }>>
  >({});

  const [pullModelName, setPullModelName] = useState('');
  const [pulling, setPulling] = useState(false);
  const [pullProgress, setPullProgress] = useState<{
    status: string;
    total?: number;
    completed?: number;
    percent?: number;
  } | null>(null);
  const pullAbortRef = useRef<AbortController | null>(null);

  const formatBytes = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handlePullOllamaModel = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = pullModelName.trim();
    if (!name || pulling) return;
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    setErrorMsg('');
    setPulling(true);
    setPullProgress({ status: 'Starting download...' });
    const controller = new AbortController();
    pullAbortRef.current = controller;
    try {
      await api.pullAiModel(
        name,
        (prog) => setPullProgress(prog),
        currentCred?.id,
        controller.signal,
      );
      setPullProgress({ status: `Installed ${name}`, percent: 100 });
      setPullModelName('');
      const freshStatus = await api.getAiStatus().catch(() => null);
      if (freshStatus) setAiStatus(freshStatus);
      if (currentCred) {
        await loadModelsForCredential('ollama', currentCred.id, true);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } else {
        setPullProgress({ status: 'Download cancelled' });
      }
    } finally {
      pullAbortRef.current = null;
      setPulling(false);
    }
  };

  useEffect(() => {
    api
      .getAiStatus()
      .then((status) => {
        setAiStatus(status);
        if (status.defaultModel) setFallbackModel(status.defaultModel);
      })
      .catch(() => {});
  }, []);

  const loadModelsForCredential = async (providerId: AiProviderId, credentialId: string, refresh = false) => {
    const providerMeta = AI_MODEL_PROVIDERS.find((p) => p.id === providerId);
    if (!providerMeta?.supportsLiveCatalog) {
      const showcase = AI_SHOWCASE_MODELS.filter((m) => m.provider === providerId);
      setModelsByProvider((prev) => ({ ...prev, [providerId]: showcase }));
      if (showcase[0]) setSelectedModelId(showcase[0].id);
      return;
    }
    setLoadingModels(true);
    setErrorMsg('');
    const t0 = performance.now();
    try {
      const res = await api.getAiModels(credentialId, refresh);
      const latencyMs = Math.round(performance.now() - t0);
      const items: AiModelShowcaseItem[] = res.models.map((m) => ({
        id: m.id,
        name: m.name,
        provider: providerId,
        description: m.description,
        contextLength: m.contextLength,
      }));
      setModelsByProvider((prev) => ({ ...prev, [providerId]: items }));
      setConnectionState((prev) => ({
        ...prev,
        [providerId]: { status: 'healthy', latencyMs, message: `${items.length} models verified` },
      }));
      if (items[0]) setSelectedModelId(items[0].id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      setConnectionState((prev) => ({
        ...prev,
        [providerId]: { status: 'error', message: msg },
      }));
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    api
      .listCredentials()
      .then((creds) => {
        if (!active) return;
        const map: Partial<Record<AiProviderId, { id: string; name: string }>> = {};
        for (const p of AI_MODEL_PROVIDERS) {
          const found = creds.find((c) => c.provider === `model-${p.id}`);
          if (found) map[p.id] = { id: found.id, name: found.name };
        }
        setProviderCredentials(map);
        const initialCred = map[selectedProviderId];
        if (initialCred && !modelsByProvider[selectedProviderId]) {
          void loadModelsForCredential(selectedProviderId, initialCred.id);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const selectedProvider = useMemo(
    () => AI_MODEL_PROVIDERS.find((p) => p.id === selectedProviderId) ?? AI_MODEL_PROVIDERS[0],
    [selectedProviderId]
  );

  const currentCred = providerCredentials[selectedProviderId];
  const showcaseModels = useMemo(
    () => AI_SHOWCASE_MODELS.filter((m) => m.provider === selectedProviderId),
    [selectedProviderId]
  );
  const currentModels =
    modelsByProvider[selectedProviderId]?.length
      ? modelsByProvider[selectedProviderId]!
      : showcaseModels;
  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return currentModels;
    return currentModels.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
    );
  }, [currentModels, modelSearch]);
  const activeModel = currentModels.find((m) => m.id === selectedModelId) ?? currentModels[0];
  const currentConn = connectionState[selectedProviderId];
  const getCapabilities = (m: AiModelShowcaseItem): string[] => {
    const id = m.id.toLowerCase();
    const caps: string[] = [];
    if (id.includes('o1') || id.includes('o3') || id.includes('r1') || id.includes('reasoner') || id.includes('thinking')) {
      caps.push('Reasoning');
    }
    if (id.includes('coder') || id.includes('codestral') || id.includes('gpt-4') || id.includes('claude') || id.includes('gemini-2.5')) {
      caps.push('Code');
    }
    if (id.includes('4o') || id.includes('gemini') || id.includes('claude-3') || id.includes('claude-sonnet') || id.includes('claude-opus')) {
      caps.push('Multimodal');
    }
    if (caps.length === 0) caps.push('Chat');
    return caps;
  };

  const handleSelectProvider = (id: AiProviderId) => {
    setSelectedProviderId(id);
    setModelSearch('');
    setErrorMsg('');
    setChatReply('');
    const cred = providerCredentials[id];
    const cached = modelsByProvider[id];
    if (cached && cached[0]) {
      setSelectedModelId(cached[0].id);
    } else if (cred) {
      void loadModelsForCredential(id, cred.id);
    } else {
      setSelectedModelId('');
    }
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) return;
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    setSavingKey(true);
    setErrorMsg('');
    try {
      const saved = await api.createCredential({
        ...(currentCred ? { id: currentCred.id } : {}),
        name: `${selectedProvider.name} API key`,
        provider: `model-${selectedProvider.id}`,
        data: { apiKey: apiKeyInput.trim() },
      });
      onCredentialSaved(saved);
      setProviderCredentials((prev) => ({
        ...prev,
        [selectedProvider.id]: { id: saved.id, name: saved.name },
      }));
      setApiKeyInput('');
      await loadModelsForCredential(selectedProvider.id, saved.id, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKey(false);
    }
  };

  const handleQuickChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatPrompt.trim() || !currentCred || !activeModel || chatLoading) return;
    setChatLoading(true);
    setErrorMsg('');
    try {
      const res = await api.chatWithModel(currentCred.id, activeModel.id, [
        { role: 'user', content: chatPrompt.trim() },
      ]);
      setChatReply(res.reply);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className="vigna-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">AI Models &amp; Providers</h1>
          <p className="vigna-page__subtitle">
            Configure and manage your AI models, API keys, and fallback routing.
          </p>
        </div>
      </div>

      <div className="vigna-models-layout">
        {/* Left Provider List */}
        <aside className="vigna-models-list">
          {AI_MODEL_PROVIDERS.map((p) => {
            const isSelected = p.id === selectedProviderId;
            const isConnected = Boolean(providerCredentials[p.id]);
            return (
              <button
                key={p.id}
                type="button"
                className={`vigna-provider-item ${isSelected ? 'is-active' : ''}`}
                onClick={() => handleSelectProvider(p.id)}
              >
                <ProviderLogo id={p.id} name={p.name} size={26} />
                <div className="vigna-provider-item__info">
                  <strong>{p.name}</strong>
                  <span>{isConnected ? 'Connected' : p.domain}</span>
                </div>
                {isConnected && <span className="vigna-dot-green" title="API key saved" />}
              </button>
            );
          })}
        </aside>

        {/* Right Detail Panel */}
        <section className="vigna-models-detail">
          <div className="vigna-card">
            <div className="vigna-model-hero">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <ProviderLogo id={selectedProvider.id} name={selectedProvider.name} size={36} />
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>{selectedProvider.name}</h2>
                  <p className="vigna-page__subtitle">{selectedProvider.description}</p>
                </div>
              </div>
              <span className={`vigna-badge-pill ${currentCred ? 'is-active' : ''}`}>
                {currentCred ? 'Active' : 'Not Configured'}
              </span>
            </div>

            <div className="vigna-metrics-3">
              <div className="vigna-metric-box">
                <strong>
                  {activeModel ? formatModelContext(activeModel.contextLength).replace(' token context', '') : '128K+'}
                </strong>
                <span>Context Window</span>
              </div>
              <div className="vigna-metric-box">
                <strong>{currentModels.length || '—'}</strong>
                <span>Available Models</span>
              </div>
              <div className="vigna-metric-box">
                <strong>{aiStatus?.hasCloudFallback ? 'Cloud + Local' : 'Local Ollama'}</strong>
                <span>VIGNA Fallback</span>
              </div>
            </div>

            {/* Key Configuration */}
            <form className="vigna-key-form" onSubmit={(e) => void handleSaveKey(e)}>
              <div className="vigna-key-form__top">
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                  <KeyRound size={14} style={{ color: '#10b981' }} />
                  <span>{selectedProvider.keyLabel}</span>
                </label>
                <a
                  href={selectedProvider.keyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="pulse-link-btn"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <span>Get API key</span>
                  <ExternalLink size={11} />
                </a>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="password"
                  className="field-input"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={currentCred ? '•••••••• (key saved — enter new key to replace)' : `Paste ${selectedProvider.keyLabel}...`}
                />
                <button type="submit" className="btn btn--primary" disabled={savingKey}>
                  {savingKey ? 'Saving...' : currentCred ? 'Update Key' : 'Save Key'}
                </button>
                {currentCred && (
                  <button
                    type="button"
                    className="vigna-btn-outline"
                    style={{ flex: '0 0 auto' }}
                    onClick={() => void loadModelsForCredential(selectedProvider.id, currentCred.id, true)}
                    title="Refresh live models"
                  >
                    <RefreshCw size={13} />
                  </button>
                )}
              </div>
            </form>

            {errorMsg && (
              <div className="vigna-error-banner">{errorMsg}</div>
            )}
          </div>

          {/* Model Routing & Provider Status */}
          <div className="vigna-models-subgrid">
            <div className="vigna-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <div>
                  <strong style={{ fontSize: 13 }}>Model Routing</strong>
                  <div className="vigna-page__subtitle">Automatic failover across VIGNA models</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={routingEnabled}
                  className={`vigna-toggle ${routingEnabled ? 'is-on' : ''}`}
                  onClick={() => setRoutingEnabled((v) => !v)}
                >
                  <span />
                </button>
              </div>
              <label className="vigna-field">
                <span>Fallback Model</span>
                <select
                  className="field-input"
                  value={fallbackModel}
                  onChange={(e) => setFallbackModel(e.target.value)}
                >
                  {(aiStatus?.models ?? [
                    { alias: 'vigna-core', name: 'VIGNA Core', freeTier: true },
                    { alias: 'vigna-nano', name: 'VIGNA Nano', freeTier: true },
                    { alias: 'vigna-pro', name: 'VIGNA Pro', freeTier: true },
                  ]).map((m) => (
                    <option key={m.alias} value={m.alias}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="vigna-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Provider Status</strong>
                {currentCred && (
                  <button
                    type="button"
                    className="vigna-btn-outline"
                    style={{ flex: '0 0 auto', padding: '4px 10px', fontSize: 11 }}
                    disabled={loadingModels}
                    onClick={() => void loadModelsForCredential(selectedProvider.id, currentCred.id, true)}
                  >
                    {loadingModels ? 'Testing...' : 'Test Connection'}
                  </button>
                )}
              </div>
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    color: currentConn?.status === 'error' ? '#f87171' : '#10b981',
                  }}
                >
                  <CheckCircle2 size={14} />
                  <span>
                    {currentConn?.status === 'healthy'
                      ? `Connected (${currentConn.latencyMs}ms)`
                      : currentConn?.status === 'error'
                        ? 'Connection Failed'
                        : currentCred
                          ? 'Encrypted Key Saved in Server Vault'
                          : aiStatus?.configuredProvider
                            ? `VIGNA Default: ${aiStatus.configuredProvider}`
                            : 'Not Configured'}
                  </span>
                </div>
                <div style={{ color: '#9ca6a0' }}>
                  {currentConn?.message
                    ? currentConn.message
                    : currentCred
                      ? `${currentModels.length} models available for ${selectedProvider.name}`
                      : 'Save an API key above (AES-encrypted on server) to verify live connectivity.'}
                </div>
              </div>
            </div>
          </div>

          {/* Local Ollama Model Puller */}
          {selectedProvider.id === 'ollama' && (
            <div className="vigna-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: 13 }}>Install Local Ollama Model</strong>
                  <div className="vigna-page__subtitle">
                    Pull open-weight models into your persistent Ollama volume ({aiStatus?.installedModels?.length ?? 0} installed)
                  </div>
                </div>
              </div>
              <form className="vigna-key-form" onSubmit={(e) => void handlePullOllamaModel(e)}>
                <input
                  className="field-input"
                  value={pullModelName}
                  onChange={(e) => setPullModelName(e.target.value)}
                  placeholder="e.g. qwen2.5:1.5b, llama3.2:3b, mistral:7b"
                  disabled={pulling}
                />
                {pulling ? (
                  <button
                    type="button"
                    className="vigna-btn-subtle"
                    onClick={() => pullAbortRef.current?.abort()}
                  >
                    <X size={13} /> Cancel
                  </button>
                ) : (
                  <button type="submit" className="btn btn--primary" disabled={!pullModelName.trim()}>
                    <Download size={13} /> Pull Model
                  </button>
                )}
              </form>
              {pullProgress && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#9ca6a0', marginBottom: 4 }}>
                    <span>{pullProgress.status}</span>
                    <span className="vigna-mono">
                      {pullProgress.total && pullProgress.completed !== undefined
                        ? `${formatBytes(pullProgress.completed)} / ${formatBytes(pullProgress.total)} (${pullProgress.percent ?? 0}%)`
                        : pullProgress.percent !== undefined
                          ? `${pullProgress.percent}%`
                          : ''}
                    </span>
                  </div>
                  <div className="vigna-step-bar-track">
                    <div
                      className="vigna-step-bar-fill"
                      style={{ width: `${pullProgress.percent ?? (pulling ? 15 : 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* All Available Models for Selected Company */}
          <div className="vigna-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13 }}>
                All {selectedProvider.name} Models ({filteredModels.length})
              </strong>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {loadingModels && <LoaderCircle size={14} className="spin" />}
                <input
                  className="field-input"
                  style={{ width: 200, fontSize: 12, padding: '5px 10px' }}
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder={`Filter ${selectedProvider.name} models...`}
                />
              </div>
            </div>
            <div className="vigna-all-models-grid">
              {filteredModels.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`vigna-model-row-card ${activeModel?.id === m.id ? 'is-active' : ''}`}
                  onClick={() => setSelectedModelId(m.id)}
                >
                  <div className="vigna-model-row-card__top">
                    <strong>{m.name}</strong>
                    <span className="vigna-badge-pill">
                      {formatModelContext(m.contextLength).replace(' token context', '')}
                    </span>
                  </div>
                  <div className="vigna-mono" style={{ fontSize: 11, color: '#10b981' }}>
                    {m.id}
                  </div>
                  <p>{m.description}</p>
                  <div className="vigna-cap-row">
                    {getCapabilities(m).map((cap) => (
                      <span key={cap} className="vigna-cap-chip">
                        {cap}
                      </span>
                    ))}
                  </div>
                </button>
              ))}
            </div>
            {currentCred && selectedProvider.supportsLiveCatalog && (
              <form onSubmit={(e) => void handleQuickChat(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="field-input"
                    value={chatPrompt}
                    onChange={(e) => setChatPrompt(e.target.value)}
                    placeholder={`Send a test prompt to ${activeModel?.name ?? selectedProvider.name}...`}
                  />
                  <button type="submit" className="btn btn--primary" disabled={chatLoading || !activeModel}>
                    <Send size={13} />
                    <span>{chatLoading ? 'Sending...' : 'Test'}</span>
                  </button>
                </div>
              </form>
            )}
            {chatReply && (
              <pre className="vigna-test-reply">{chatReply}</pre>
            )}
          </div>
          <p className="vigna-disclaimer">
            All AI provider names and marks belong to their respective owners. API keys are AES-encrypted server-side.
          </p>
        </section>
      </div>
    </div>
  );
}
