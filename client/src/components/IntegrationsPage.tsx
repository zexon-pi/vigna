import { useMemo, useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import type { PluginDefinition, PluginField } from '@automate/shared';
import { PluginIcon } from './PluginIcon';
import { isAiModelPlugin } from '../pluginGroups';

interface IntegrationsPageProps {
  plugins: PluginDefinition[];
  onToggle: (id: string) => Promise<void>;
  onCreate: (
    plugin: Omit<PluginDefinition, 'id' | 'builtIn' | 'enabled'>
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onOpenCredentials: () => void;
  isAuthenticated: boolean;
  onRequestSignIn: () => void;
}

export function IntegrationsPage({
  plugins,
  onToggle,
  onCreate,
  onDelete,
  onOpenCredentials,
  isAuthenticated,
  onRequestSignIn,
}: IntegrationsPageProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [enabledOnly, setEnabledOnly] = useState(false);
  const [limit, setLimit] = useState(48);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [customCategory, setCustomCategory] = useState('Custom');
  const [accent, setAccent] = useState('#10b981');
  const [fieldKeys, setFieldKeys] = useState('endpoint, message');
  const [handlerCode, setHandlerCode] = useState(
    `// Available: config, input, fetch\nreturn {\n  ok: true,\n  endpoint: config.endpoint,\n  message: config.message,\n  received: input\n};`
  );

  const catalogPlugins = useMemo(
    () => plugins.filter((p) => !isAiModelPlugin(p)),
    [plugins]
  );

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of catalogPlugins) {
      counts.set(p.category, (counts.get(p.category) || 0) + 1);
    }
    return ['All', ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)];
  }, [catalogPlugins]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalogPlugins.filter((p) => {
      if (enabledOnly && !p.enabled) return false;
      if (category !== 'All' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [catalogPlugins, category, enabledOnly, query]);

  const visible = filtered.slice(0, limit);
  const connectedCount = catalogPlugins.filter((p) => p.enabled).length;

  const handleToggle = async (id: string) => {
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    setBusyId(id);
    try {
      await onToggle(id);
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequestSignIn();
      return;
    }
    if (!name.trim()) return;
    const fields: PluginField[] = fieldKeys
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((key) => ({
        key,
        label: key.charAt(0).toUpperCase() + key.slice(1),
        type: 'text',
      }));
    await onCreate({
      name: name.trim(),
      description: description.trim() || 'Custom workflow plugin',
      category: customCategory.trim() || 'Custom',
      accent,
      fields,
      handlerCode,
    });
    setName('');
    setDescription('');
    setCreating(false);
  };

  return (
    <div className="vigna-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">Integrations</h1>
          <p className="vigna-page__subtitle">
            Connect your favorite tools and services. {connectedCount} of {catalogPlugins.length} connected.
          </p>
        </div>

        <button
          type="button"
          className="btn btn--primary"
          onClick={() => setCreating((v) => !v)}
        >
          {creating ? <X size={14} /> : <Plus size={14} />}
          <span>{creating ? 'Cancel' : 'Add Custom Plugin'}</span>
        </button>
      </div>

      {creating && (
        <form className="vigna-card vigna-custom-form" onSubmit={(e) => void handleCreateSubmit(e)}>
          <div className="vigna-custom-form__grid">
            <label className="vigna-field">
              <span>Plugin Name</span>
              <input
                className="field-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Acme Webhook"
                required
              />
            </label>
            <label className="vigna-field">
              <span>Category</span>
              <input
                className="field-input"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Custom"
              />
            </label>
            <label className="vigna-field">
              <span>Accent Color</span>
              <input
                type="color"
                className="field-input"
                style={{ height: 36, padding: 3 }}
                value={accent}
                onChange={(e) => setAccent(e.target.value)}
              />
            </label>
            <label className="vigna-field">
              <span>Config Fields (comma separated)</span>
              <input
                className="field-input"
                value={fieldKeys}
                onChange={(e) => setFieldKeys(e.target.value)}
                placeholder="endpoint, message"
              />
            </label>
          </div>
          <label className="vigna-field">
            <span>Description</span>
            <input
              className="field-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this plugin do?"
            />
          </label>
          <label className="vigna-field">
            <span>Sandboxed Handler Code (JS)</span>
            <textarea
              className="field-input"
              rows={4}
              value={handlerCode}
              onChange={(e) => setHandlerCode(e.target.value)}
              style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}
            />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn--ghost" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary">
              Save Custom Plugin
            </button>
          </div>
        </form>
      )}

      <div className="vigna-search-bar">
        <Search size={15} />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(48);
          }}
          placeholder="Search integrations..."
          aria-label="Search integrations"
        />
      </div>

      <div className="vigna-pills" role="tablist" aria-label="Integration categories">
        <button
          type="button"
          className={`vigna-pill ${enabledOnly ? 'is-active' : ''}`}
          onClick={() => {
            setEnabledOnly((v) => !v);
            setLimit(48);
          }}
        >
          Connected Only ({connectedCount})
        </button>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            className={`vigna-pill ${category === cat ? 'is-active' : ''}`}
            onClick={() => {
              setCategory(cat);
              setLimit(48);
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="vigna-integrations-grid">
        {visible.map((p) => (
          <article key={p.id} className="vigna-int-card">
            <div className="vigna-int-card__head">
              <PluginIcon name={p.name} accent={p.accent} iconUrl={p.iconUrl} size={32} />
              {!p.builtIn && (
                <button
                  type="button"
                  className="vigna-icon-delete"
                  title="Delete custom plugin"
                  onClick={() => void onDelete(p.id)}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>

            <div className="vigna-int-card__body">
              <h3 className="vigna-int-card__name">{p.name}</h3>
              <p className="vigna-int-card__desc">{p.description}</p>
            </div>

            <div className="vigna-int-card__footer">
              <div className={`vigna-int-status ${p.enabled ? 'is-connected' : ''}`}>
                <span className="vigna-int-status__dot" />
                <span>{p.enabled ? 'Connected' : p.category}</span>
              </div>
              <div className="vigna-int-card__actions">
                {p.enabled ? (
                  <>
                    <button
                      type="button"
                      className="vigna-btn-outline"
                      onClick={onOpenCredentials}
                    >
                      Configure
                    </button>
                    <button
                      type="button"
                      className="vigna-btn-subtle"
                      disabled={busyId === p.id}
                      onClick={() => void handleToggle(p.id)}
                      title="Disconnect"
                    >
                      {busyId === p.id ? '...' : 'Disable'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="vigna-btn-outline is-full"
                    disabled={busyId === p.id}
                    onClick={() => void handleToggle(p.id)}
                  >
                    {busyId === p.id ? 'Connecting...' : 'Connect'}
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="vigna-empty-state">No integrations match "{query}".</div>
      )}

      {filtered.length > visible.length && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
          <button
            type="button"
            className="vigna-btn-outline"
            onClick={() => setLimit((l) => l + 48)}
          >
            Load more ({filtered.length - visible.length} remaining)
          </button>
        </div>
      )}

      <p className="vigna-disclaimer">
        All product names, logos, and brands are property of their respective owners and are used solely to identify supported integrations.
      </p>
    </div>
  );
}
