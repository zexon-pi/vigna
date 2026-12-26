import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BrainCircuit, CheckCircle2, ExternalLink, KeyRound, LoaderCircle, MessageSquare, Plus, Power, Puzzle, Search, Send, Trash2, X } from 'lucide-react';
import type { Credential, PluginDefinition, PluginField } from '@automate/shared';
import { PluginIcon } from './PluginIcon';
import { isAiModelPlugin } from '../pluginGroups';
import { AI_MODEL_PROVIDERS, formatModelContext, providerLogoUrl, type AiModelShowcaseItem, type AiProviderId } from '../aiModelCatalog';
import { api } from '../api';

interface PluginsModalProps {
  plugins: PluginDefinition[];
  view: 'integrations' | 'ai';
  onClose: () => void;
  onToggle: (id: string) => Promise<void>;
  onCreate: (
    plugin: Omit<PluginDefinition, 'id' | 'builtIn' | 'enabled'>
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  isAuthenticated: boolean;
  onRequestSignIn: () => void;
  onCredentialSaved: (credential: Credential) => void;
}

export function PluginsModal({
  plugins,
  view,
  onClose,
  onToggle,
  onCreate,
  onDelete,
  isAuthenticated,
  onRequestSignIn,
  onCredentialSaved,
}: PluginsModalProps) {
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [limit, setLimit] = useState(48);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [customCategory, setCustomCategory] = useState('Custom');
  const [accent, setAccent] = useState('#a855f7');
  const [fieldKeys, setFieldKeys] = useState('endpoint, message');
  const [handlerCode, setHandlerCode] = useState(
    `// Available: config, input, fetch\nreturn {\n  ok: true,\n  endpoint: config.endpoint,\n  message: config.message,\n  received: input\n};`
  );
  const [modelCards, setModelCards] = useState<AiModelShowcaseItem[]>([]);
  const [providerCredentials, setProviderCredentials] = useState<Partial<Record<AiProviderId, { id: string; name: string }>>>({});
  const [providerKey, setProviderKey] = useState('');
  const [connectProvider, setConnectProvider] = useState<AiProviderId | null>(null);
  const [keySaving, setKeySaving] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [modelProviderFilter, setModelProviderFilter] = useState<'All' | AiProviderId>('All');
  const [selectedModel, setSelectedModel] = useState<AiModelShowcaseItem | null>(null);
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');

  const loadLiveCatalog = async (credentialId: string, refresh = false) => {
    setCatalogLoading(true);
    setCatalogError('');
    try {
      const result = await api.getAiModels(credentialId, refresh);
      setModelCards((previous) => [
        ...previous.filter((model) => model.provider !== result.provider),
        ...result.models.map((model) => ({
        id: model.id,
        name: model.name,
        provider: result.provider,
        description: model.description,
        contextLength: model.contextLength,
      }))]);
      setLimit(48);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : String(error));
    } finally {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    if (view !== 'ai' || !isAuthenticated) return;
    let active = true;
    api.listCredentials().then((credentials) => {
      if (!active) return;
      const saved = AI_MODEL_PROVIDERS.flatMap((provider) => {
        const credential = credentials.find((item) => item.provider === `model-${provider.id}`);
        return credential ? [{ provider: provider.id, credential: { id: credential.id, name: credential.name } }] : [];
      });
      setProviderCredentials(Object.fromEntries(saved.map(({ provider, credential }) => [provider, credential])) as Partial<Record<AiProviderId, { id: string; name: string }>>);
      if (saved.length) {
        setCatalogLoading(true);
        void Promise.all(saved.map(({ credential }) => api.getAiModels(credential.id).catch((error) => ({ error }))))
          .then((results) => {
            if (!active) return;
            const valid = results.filter((result): result is Exclude<typeof result, { error: unknown }> => !('error' in result));
            setModelCards(valid.flatMap((result) => result.models.map((model) => ({
              id: model.id, name: model.name, provider: result.provider, description: model.description, contextLength: model.contextLength,
            }))));
            const firstError = results.find((result) => 'error' in result) as { error?: unknown } | undefined;
            if (firstError?.error) setCatalogError(firstError.error instanceof Error ? firstError.error.message : 'Could not load a provider model list.');
          }).finally(() => { if (active) setCatalogLoading(false); });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [view, isAuthenticated]);

  const handleSaveProviderKey = async (event: React.FormEvent, providerId: AiProviderId) => {
    event.preventDefault();
    if (!providerKey.trim()) return;
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    setKeySaving(true);
    setCatalogError('');
    try {
      const existing = providerCredentials[providerId];
      const provider = AI_MODEL_PROVIDERS.find((item) => item.id === providerId)!;
      const saved = await api.createCredential({
        ...(existing ? { id: existing.id } : {}),
        name: `${provider.name} API key`,
        provider: `model-${providerId}`,
        data: { apiKey: providerKey.trim() },
      });
      onCredentialSaved(saved);
      setProviderCredentials((previous) => ({ ...previous, [providerId]: { id: saved.id, name: saved.name } }));
      setProviderKey('');
      setConnectProvider(null);
      await loadLiveCatalog(saved.id, true);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : String(error));
    } finally {
      setKeySaving(false);
    }
  };

  const handleChatSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = chatDraft.trim();
    const modelCredential = selectedModel ? providerCredentials[selectedModel.provider] : undefined;
    if (!text || !selectedModel?.id || !modelCredential || chatLoading) return;
    const nextMessages = [...chatMessages, { role: 'user' as const, content: text }];
    setChatMessages(nextMessages);
    setChatDraft('');
    setChatError('');
    setChatLoading(true);
    try {
      const result = await api.chatWithModel(modelCredential.id, selectedModel.id, nextMessages.slice(-20));
      setChatMessages([...nextMessages, { role: 'assistant', content: result.reply }]);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : String(error));
    } finally {
      setChatLoading(false);
    }
  };

  const scopedPlugins = useMemo(
    () => plugins.filter((plugin) => view === 'ai' ? isAiModelPlugin(plugin) : !isAiModelPlugin(plugin)),
    [plugins, view]
  );

  const categories = useMemo(() => {
    const set = new Set<string>(['All', 'Enabled']);
    for (const p of scopedPlugins) set.add(p.category);
    return Array.from(set);
  }, [scopedPlugins, view]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedPlugins.filter((p) => {
      if (category === 'Enabled' && !p.enabled) return false;
      if (category !== 'All' && category !== 'Enabled' && p.category !== category) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [scopedPlugins, query, category]);

  const visible = filtered.slice(0, limit);
  const providerOptions = useMemo(
    () => ['All', ...AI_MODEL_PROVIDERS.filter((provider) => providerCredentials[provider.id]).map((provider) => provider.id)],
    [providerCredentials]
  );
  const visibleModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return modelCards.filter((model) => {
      if (modelProviderFilter !== 'All' && model.provider !== modelProviderFilter) return false;
      return !q || `${model.name} ${model.provider} ${model.description ?? ''}`.toLowerCase().includes(q);
    }).slice(0, limit);
  }, [modelCards, query, modelProviderFilter, limit]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const fields: PluginField[] = fieldKeys
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((key) => ({
        key,
        label: key.charAt(0).toUpperCase() + key.slice(1),
        type: 'text',
        placeholder: `Enter ${key} (supports {{field}})`,
      }));

    await onCreate({
      name: name.trim(),
      description: description.trim() || 'Custom automation plugin',
      category: customCategory.trim() || 'Custom',
      accent,
      fields,
      handlerCode,
    });
    setCreating(false);
    setName('');
    setDescription('');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            {view === 'ai' ? <BrainCircuit size={18} /> : <Puzzle size={18} />}
            <span>{view === 'ai' ? `AI Models (${modelCards.length})` : `Plugins &amp; Integrations (${scopedPlugins.length})`}</span>
          </div>
          <div className="modal__actions">
            {view === 'integrations' && <button
              type="button"
              className="btn btn--primary"
              onClick={() => setCreating((v) => !v)}
            >
              <Plus size={14} /> {creating ? 'Back to Catalog' : 'Add Custom Plugin'}
            </button>}
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="modal__body">
          {creating ? (
            <form className="plugin-form" onSubmit={handleSubmit}>
              <div className="plugin-form__row">
                <div>
                  <label className="field-label">Plugin Name</label>
                  <input
                    className="field-input"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Telegram Bot"
                  />
                </div>
                <div>
                  <label className="field-label">Category</label>
                  <input
                    className="field-input"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Color</label>
                  <input
                    type="color"
                    className="field-input color-input"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="field-label">Description</label>
                <input
                  className="field-input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What does this plugin do?"
                />
              </div>

              <div>
                <label className="field-label">Config Fields (comma-separated keys)</label>
                <input
                  className="field-input code"
                  value={fieldKeys}
                  onChange={(e) => setFieldKeys(e.target.value)}
                  placeholder="apiUrl, token, message"
                />
              </div>

              <div>
                <label className="field-label">
                  Async JS Handler (receives <code>config</code>, <code>input</code>,{' '}
                  <code>fetch</code>)
                </label>
                <textarea
                  className="field-textarea code"
                  rows={8}
                  value={handlerCode}
                  onChange={(e) => setHandlerCode(e.target.value)}
                />
              </div>

              <div className="plugin-form__footer">
                <button type="submit" className="btn btn--primary">
                  Save &amp; Install Plugin
                </button>
              </div>
            </form>
          ) : (
            <>
              {view === 'ai' ? (
                selectedModel ? (
                  <section className="ai-chat-view">
                    <button type="button" className="btn btn--ghost ai-chat-back" onClick={() => { setSelectedModel(null); setChatMessages([]); setChatError(''); }}>
                      <ArrowLeft size={14} /> Back to model catalog
                    </button>
                    <div className="ai-chat-heading">
                      <PluginIcon name={AI_MODEL_PROVIDERS.find((provider) => provider.id === selectedModel.provider)?.name ?? selectedModel.provider} accent="#6674ed" iconUrl={providerLogoUrl(selectedModel.provider)} size={38} />
                      <div><h2>{selectedModel.name}</h2><p>{AI_MODEL_PROVIDERS.find((provider) => provider.id === selectedModel.provider)?.name ?? selectedModel.provider} · {formatModelContext(selectedModel.contextLength)}</p></div>
                    </div>
                    <div className="ai-chat-transcript" aria-live="polite">
                      {chatMessages.length === 0 && <div className="ai-chat-empty"><MessageSquare size={20} /><span>Start a conversation with {selectedModel.name}.</span></div>}
                      {chatMessages.map((message, index) => (
                        <div className={`ai-chat-message ai-chat-message--${message.role}`} key={`${message.role}-${index}`}>
                          <span>{message.role === 'user' ? 'You' : selectedModel.name}</span>
                          <p>{message.content}</p>
                        </div>
                      ))}
                      {chatLoading && <div className="ai-chat-thinking"><LoaderCircle size={15} className="spin" /> Waiting for model response…</div>}
                    </div>
                    {chatError && <div className="error-banner">{chatError}</div>}
                    <form className="ai-chat-compose" onSubmit={handleChatSubmit}>
                      <textarea className="field-textarea" rows={3} value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder={`Message ${selectedModel.name}…`} />
                      <div><span>Provider usage may be billed when you send a message.</span><button className="btn btn--primary" type="submit" disabled={!chatDraft.trim() || chatLoading}><Send size={14} /> Send</button></div>
                    </form>
                  </section>
                ) : (
                <>
                  <div className="ai-showcase-intro">
                    <div>
                      <span className="ai-showcase-kicker">AI MODEL DIRECTORY</span>
                      <h2>Connect a provider, choose a model</h2>
                      <p>Each provider uses the client’s own API key. VIGNA loads the models available to that key.</p>
                    </div>
                    <span className="ai-showcase-total">{modelCards.length.toLocaleString()} models connected</span>
                  </div>
                  <div className="ai-provider-connect-grid">
                    {AI_MODEL_PROVIDERS.map((provider) => {
                      const credential = providerCredentials[provider.id];
                      const providerModelCount = modelCards.filter((model) => model.provider === provider.id).length;
                      const showForm = connectProvider === provider.id;
                      return (
                        <section className="ai-provider-card" key={provider.id}>
                          <div className="ai-provider-card__top">
                            <PluginIcon name={provider.name} accent="#6674ed" iconUrl={providerLogoUrl(provider.id)} size={34} />
                            <div><strong>{provider.name}</strong><span>{credential ? `${providerModelCount} available models` : 'Provider API key'}</span></div>
                            {credential && <CheckCircle2 size={16} className="ai-provider-card__connected" />}
                          </div>
                          <p>{provider.description}</p>
                          {showForm && isAuthenticated ? (
                            <form className="ai-provider-key-form" onSubmit={(event) => void handleSaveProviderKey(event, provider.id)}>
                              <input className="field-input" type="password" value={providerKey} onChange={(event) => setProviderKey(event.target.value)} placeholder={`Paste ${provider.keyLabel}`} autoComplete="new-password" required />
                              <button className="btn btn--primary" type="submit" disabled={!providerKey.trim() || keySaving}>{keySaving ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />} {keySaving ? 'Connecting…' : 'Save key & load models'}</button>
                              <button className="btn btn--ghost" type="button" onClick={() => { setConnectProvider(null); setProviderKey(''); }}>Cancel</button>
                              <a href={provider.keyUrl} target="_blank" rel="noreferrer">Get a key <ExternalLink size={12} /></a>
                            </form>
                          ) : showForm ? (
                            <button type="button" className="btn btn--primary" onClick={onRequestSignIn}>Sign in to connect</button>
                          ) : credential ? (
                            <div className="ai-provider-card__actions">
                              <span>{credential.name}</span>
                              <button type="button" className="btn btn--ghost" onClick={() => { setConnectProvider(provider.id); setProviderKey(''); }}>Update key</button>
                              <button type="button" className="btn btn--ghost" onClick={() => void loadLiveCatalog(credential.id, true)} disabled={catalogLoading}>{catalogLoading ? <LoaderCircle size={14} className="spin" /> : 'Refresh models'}</button>
                            </div>
                          ) : (
                            <button type="button" className="btn btn--ghost" onClick={() => { setConnectProvider(provider.id); setProviderKey(''); }}><KeyRound size={13} /> Connect {provider.name}</button>
                          )}
                        </section>
                      );
                    })}
                  </div>
                  {catalogError && <div className="error-banner">{catalogError}</div>}
                  {catalogLoading && <div className="ai-catalog-loading"><LoaderCircle size={15} className="spin" /> Loading the provider’s current models…</div>}
                  <div className="plugin-toolbar">
                    <div className="plugin-search-wrap">
                      <Search size={14} className="plugin-search-icon" />
                      <input
                        className="field-input plugin-search-input"
                        placeholder="Search connected models..."
                        value={query}
                        onChange={(e) => { setQuery(e.target.value); setLimit(48); }}
                      />
                    </div>
                    <select className="field-input ai-provider-filter" value={modelProviderFilter} onChange={(event) => { setModelProviderFilter(event.target.value as 'All' | AiProviderId); setLimit(48); }} aria-label="Filter by provider">
                      {providerOptions.map((providerId) => <option value={providerId} key={providerId}>{providerId === 'All' ? 'All providers' : AI_MODEL_PROVIDERS.find((provider) => provider.id === providerId)?.name ?? providerId}</option>)}
                    </select>
                  </div>
                  <div className="ai-showcase-grid">
                    {visibleModels.map((model) => (
                      <article className="ai-showcase-card" key={`${model.provider}-${model.id}`}>
                        <div className="ai-showcase-card__top">
                          <PluginIcon name={AI_MODEL_PROVIDERS.find((provider) => provider.id === model.provider)?.name ?? model.provider} accent="#6674ed" iconUrl={providerLogoUrl(model.provider)} size={29} />
                          <span className="ai-showcase-provider">{AI_MODEL_PROVIDERS.find((provider) => provider.id === model.provider)?.name ?? model.provider}</span>
                        </div>
                        <h3>{model.name}</h3>
                        <span className="ai-showcase-type">{formatModelContext(model.contextLength)}</span>
                        {model.description && <p className="ai-showcase-description">{model.description}</p>}
                        <button type="button" className="btn btn--ghost ai-showcase-chat" onClick={() => { setSelectedModel(model); setChatMessages([]); setChatError(''); }}><MessageSquare size={13} /> Chat</button>
                      </article>
                    ))}
                  </div>
                  {visibleModels.length === 0 && <div className="empty-state">No models match that search.</div>}
                  {modelCards.filter((model) => modelProviderFilter === 'All' || model.provider === modelProviderFilter).filter((model) => !query || `${model.name} ${model.provider} ${model.description}`.toLowerCase().includes(query.toLowerCase())).length > visibleModels.length && (
                    <div className="plugin-load-more"><button type="button" className="btn btn--ghost" onClick={() => setLimit((current) => current + 48)}>Show more ({(modelCards.filter((model) => modelProviderFilter === 'All' || model.provider === modelProviderFilter).filter((model) => !query || `${model.name} ${model.provider} ${model.description}`.toLowerCase().includes(query.toLowerCase())).length - visibleModels.length).toLocaleString()} remaining)</button></div>
                  )}
                  {modelCards.length > 0 && <p className="ai-showcase-note">Model requests use the connected provider’s key. Their API billing applies only when you send a chat message.</p>}
                </>
                )
              ) : (
              <>
              <div className="plugin-guide">
                <div className="plugin-guide__count"><strong>{scopedPlugins.length}</strong> integrations <span>·</span> <strong>{scopedPlugins.filter((plugin) => plugin.enabled).length}</strong> enabled</div>
                <p>Enable integrations here, add them after a trigger with <strong>Add Step</strong>, then configure the connection in the node settings.</p>
              </div>
              <div className="plugin-toolbar">
                <div className="plugin-search-wrap">
                  <Search size={14} className="plugin-search-icon" />
                  <input
                    className="field-input plugin-search-input"
                    placeholder={`Search ${scopedPlugins.length} integrations (e.g. Stripe, Shopify, Postgres, Slack)...`}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setLimit(48);
                    }}
                  />
                </div>
                <div className="plugin-cats">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`chip ${category === cat ? 'chip--active' : ''}`}
                      onClick={() => {
                        setCategory(cat);
                        setLimit(48);
                      }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="plugin-grid">
                {visible.map((p) => (
                  <div key={p.id} className="plugin-card">
                    <div className="plugin-card__top">
                      <PluginIcon
                        name={p.name}
                        accent={p.accent}
                        iconUrl={p.iconUrl}
                        size={30}
                      />
                      <div className="plugin-card__info">
                        <div className="plugin-card__name">
                          {p.name}
                          <span className="plugin-card__cat">{p.category}</span>
                        </div>
                        <div className="plugin-card__desc">{p.description}</div>
                      </div>
                    </div>
                    <div className="plugin-card__actions">
                      <button
                        type="button"
                        className={`btn ${p.enabled ? 'btn--active' : 'btn--ghost'}`}
                        onClick={() => void onToggle(p.id)}
                      >
                        <Power size={13} />
                        {p.enabled ? 'Enabled' : 'Enable'}
                      </button>
                      {!p.builtIn && (
                        <button
                          type="button"
                          className="btn btn--danger"
                          onClick={() => void onDelete(p.id)}
                          title="Uninstall custom plugin"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {filtered.length > visible.length && (
                <div className="plugin-load-more">
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => setLimit((n) => n + 48)}
                  >
                    Show more ({filtered.length - visible.length} remaining)
                  </button>
                </div>
              )}
              </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
