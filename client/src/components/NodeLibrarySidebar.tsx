import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Search, X } from 'lucide-react';
import type { NodeKind, PluginDefinition } from '@automate/shared';
import { NODE_TEMPLATES } from '../nodeTemplates';
import { PluginIcon } from './PluginIcon';

type LibraryTab = 'all' | 'trigger' | 'ai' | 'action' | 'apps';

interface NodeLibrarySidebarProps {
  plugins: PluginDefinition[];
  onAddNode: (kind: NodeKind) => void;
  onQuickAddStep: () => void;
  onDragStartNode: (event: React.DragEvent, kind: NodeKind) => void;
  onDragEndNode: () => void;
  onOpenIntegrations: () => void;
}

export function NodeLibrarySidebar({
  plugins,
  onAddNode,
  onQuickAddStep,
  onDragStartNode,
  onDragEndNode,
  onOpenIntegrations,
}: NodeLibrarySidebarProps) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<LibraryTab>('all');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    trigger: true,
    ai: true,
    action: false,
    apps: true,
  });

  const q = search.trim().toLowerCase();

  const triggers = useMemo(
    () =>
      NODE_TEMPLATES.filter(
        (t) =>
          t.category === 'trigger' &&
          (!q || t.label.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
      ),
    [q]
  );

  const aiNodes = useMemo(
    () =>
      NODE_TEMPLATES.filter(
        (t) =>
          t.category === 'ai' &&
          (!q || t.label.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
      ),
    [q]
  );

  const actionNodes = useMemo(
    () =>
      NODE_TEMPLATES.filter(
        (t) =>
          t.category === 'action' &&
          (!q || t.label.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
      ),
    [q]
  );

  const enabledApps = useMemo(
    () =>
      plugins.filter(
        (p) =>
          p.enabled &&
          (!q ||
            p.name.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q))
      ),
    [plugins, q]
  );

  const firstMatchKind: NodeKind | null = useMemo(() => {
    if ((tab === 'all' || tab === 'trigger') && triggers[0]) return triggers[0].kind;
    if ((tab === 'all' || tab === 'ai') && aiNodes[0]) return aiNodes[0].kind;
    if ((tab === 'all' || tab === 'action') && actionNodes[0]) return actionNodes[0].kind;
    if ((tab === 'all' || tab === 'apps') && enabledApps[0]) return `plugin:${enabledApps[0].id}` as NodeKind;
    return null;
  }, [tab, triggers, aiNodes, actionNodes, enabledApps]);

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isGroupOpen = (key: string) => Boolean(q) || tab !== 'all' || openGroups[key];

  return (
    <aside className="palette">
      <div className="palette__top">
        <span className="palette__title">Node Library</span>
        <button
          type="button"
          className="btn btn--primary btn--xs"
          onClick={onQuickAddStep}
          title="Quick Add Step"
        >
          <Plus size={13} /> Step
        </button>
      </div>

      <div className="palette__search-wrap">
        <Search size={13} className="palette__search-icon" />
        <input
          className="palette__search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && firstMatchKind) {
              e.preventDefault();
              onAddNode(firstMatchKind);
            } else if (e.key === 'Escape' && search) {
              setSearch('');
            }
          }}
          placeholder="Search nodes (Enter to add)..."
          aria-label="Search nodes"
        />
        {search && (
          <button
            type="button"
            className="palette__search-clear"
            onClick={() => setSearch('')}
            aria-label="Clear node search"
          >
            <X size={12} />
          </button>
        )}
      </div>

      <div className="palette__tabs" role="tablist" aria-label="Node categories">
        {(
          [
            ['all', 'All'],
            ['trigger', 'Triggers'],
            ['ai', 'AI'],
            ['action', 'Logic'],
            ['apps', 'Apps'],
          ] as Array<[LibraryTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`palette__tab ${tab === id ? 'is-active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="palette__scroll">
        {(tab === 'all' || tab === 'trigger') && triggers.length > 0 && (
          <div className="palette__group">
            {tab === 'all' && (
              <button type="button" className="palette__group-btn" onClick={() => toggleGroup('trigger')}>
                <span>Triggers</span>
                <span className="palette__group-meta">
                  <em>{triggers.length}</em>
                  {isGroupOpen('trigger') ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>
              </button>
            )}
            {isGroupOpen('trigger') &&
              triggers.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.kind}
                    type="button"
                    className="palette-chip"
                    onClick={() => onAddNode(t.kind)}
                    draggable
                    onDragStart={(event) => onDragStartNode(event, t.kind)}
                    onDragEnd={onDragEndNode}
                    title={t.description}
                  >
                    {Icon && <Icon size={13} style={{ color: t.accent }} />}
                    <span>{t.label}</span>
                  </button>
                );
              })}
          </div>
        )}

        {(tab === 'all' || tab === 'ai') && aiNodes.length > 0 && (
          <div className="palette__group">
            {tab === 'all' && (
              <button type="button" className="palette__group-btn" onClick={() => toggleGroup('ai')}>
                <span>AI</span>
                <span className="palette__group-meta">
                  <em>{aiNodes.length}</em>
                  {isGroupOpen('ai') ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>
              </button>
            )}
            {isGroupOpen('ai') &&
              aiNodes.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.kind}
                    type="button"
                    className="palette-chip"
                    onClick={() => onAddNode(t.kind)}
                    draggable
                    onDragStart={(event) => onDragStartNode(event, t.kind)}
                    onDragEnd={onDragEndNode}
                    title={t.description}
                  >
                    {Icon && <Icon size={13} style={{ color: t.accent }} />}
                    <span>{t.label}</span>
                  </button>
                );
              })}
          </div>
        )}

        {(tab === 'all' || tab === 'action') && actionNodes.length > 0 && (
          <div className="palette__group">
            {tab === 'all' && (
              <button type="button" className="palette__group-btn" onClick={() => toggleGroup('action')}>
                <span>Logic &amp; Actions</span>
                <span className="palette__group-meta">
                  <em>{actionNodes.length}</em>
                  {isGroupOpen('action') ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>
              </button>
            )}
            {isGroupOpen('action') &&
              actionNodes.map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.kind}
                    type="button"
                    className="palette-chip"
                    onClick={() => onAddNode(t.kind)}
                    draggable
                    onDragStart={(event) => onDragStartNode(event, t.kind)}
                    onDragEnd={onDragEndNode}
                    title={t.description}
                  >
                    {Icon && <Icon size={13} style={{ color: t.accent }} />}
                    <span>{t.label}</span>
                  </button>
                );
              })}
          </div>
        )}

        {(tab === 'all' || tab === 'apps') && enabledApps.length > 0 && (
          <div className="palette__group">
            {tab === 'all' && (
              <button type="button" className="palette__group-btn" onClick={() => toggleGroup('apps')}>
                <span>Enabled Apps</span>
                <span className="palette__group-meta">
                  <em>{enabledApps.length}</em>
                  {isGroupOpen('apps') ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>
              </button>
            )}
            {isGroupOpen('apps') &&
              enabledApps.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="palette-chip"
                  onClick={() => onAddNode(`plugin:${p.id}` as NodeKind)}
                  draggable
                  onDragStart={(event) => onDragStartNode(event, `plugin:${p.id}` as NodeKind)}
                  onDragEnd={onDragEndNode}
                  title={p.description}
                >
                  <PluginIcon name={p.name} accent={p.accent} iconUrl={p.iconUrl} size={14} />
                  <span>{p.name}</span>
                </button>
              ))}
          </div>
        )}

        {!firstMatchKind && (
          <div className="palette__empty">No nodes match "{search}".</div>
        )}
      </div>

      <button type="button" className="palette__browse-btn" onClick={onOpenIntegrations}>
        Browse all integrations →
      </button>
    </aside>
  );
}
