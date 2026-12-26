import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Briefcase,
  Clock,
  GitBranch,
  Globe,
  Pencil,
  Play,
  Search,
  X,
} from 'lucide-react';
import type { NodeKind, PluginDefinition } from '@automate/shared';
import { NODE_TEMPLATES } from '../nodeTemplates';
import { PluginIcon } from './PluginIcon';

export type SectorId = 'trigger' | 'ai' | 'app' | 'data' | 'flow' | 'core';

interface SectorDef {
  id: SectorId;
  title: string;
  description: string;
  icon: React.ReactNode;
}

const SECTORS: SectorDef[] = [
  {
    id: 'trigger',
    title: 'Triggers',
    description: 'Start your workflow when an event happens',
    icon: <Play size={18} />,
  },
  {
    id: 'ai',
    title: 'AI',
    description: 'VIGNA AI, summarise, classify, draft, translate',
    icon: <Bot size={18} />,
  },
  {
    id: 'app',
    title: 'Action in an app',
    description: 'Discord, Slack, Telegram, Notion, and more',
    icon: <Globe size={18} />,
  },
  {
    id: 'data',
    title: 'Data transformation',
    description: 'Filter, split, aggregate, format, file',
    icon: <Pencil size={18} />,
  },
  {
    id: 'flow',
    title: 'Flow',
    description: 'Condition, switch, loop, merge, delay, stop',
    icon: <GitBranch size={18} />,
  },
  {
    id: 'core',
    title: 'Core',
    description: 'HTTP request, JavaScript code, webhook response',
    icon: <Briefcase size={18} />,
  },
];

interface PickerItem {
  kind: NodeKind;
  title: string;
  description: string;
  accent: string;
  iconUrl?: string;
  sector: SectorId;
}

interface WhatHappensNextDrawerProps {
  plugins: PluginDefinition[];
  onSelect: (kind: NodeKind) => void;
  onClose: () => void;
}

function mapPluginSector(p: PluginDefinition): SectorId {
  if (p.category === 'AI' || p.category === 'AI Models') return 'ai';
  if (p.category === 'Data transformation') return 'data';
  return 'app';
}

function mapTemplateSector(kind: NodeKind): SectorId {
  if (kind.startsWith('trigger:')) return 'trigger';
  if (
    kind === 'action:condition' ||
    kind === 'action:delay' ||
    kind === 'action:loop' ||
    kind === 'action:merge' ||
    kind === 'action:switch' ||
    kind === 'action:subworkflow' ||
    kind === 'action:stop' ||
    kind === 'action:approval'
  ) {
    return 'flow';
  }
  if (kind === 'action:code' || kind === 'action:filter' || kind === 'action:file') return 'data';
  if (kind === 'action:vigna-ai') return 'ai';
  return 'core';
}

export function WhatHappensNextDrawer({
  plugins,
  onSelect,
  onClose,
}: WhatHappensNextDrawerProps) {
  const [query, setQuery] = useState('');
  const [activeSector, setActiveSector] = useState<SectorId | null>(null);

  const items: PickerItem[] = useMemo(() => {
    const coreItems: PickerItem[] = NODE_TEMPLATES.map((t) => ({
      kind: t.kind,
      title: t.label,
      description: t.description,
      accent: t.accent,
      sector: mapTemplateSector(t.kind),
    }));

    const pluginItems: PickerItem[] = plugins.map((p) => ({
      kind: `plugin:${p.id}`,
      title: p.name,
      description: p.description,
      accent: p.accent,
      iconUrl: p.iconUrl,
      sector: mapPluginSector(p),
    }));

    return [...coreItems, ...pluginItems];
  }, [plugins]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return items.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
      );
    }
    if (activeSector) {
      return items.filter((item) => item.sector === activeSector);
    }
    return [];
  }, [items, query, activeSector]);

  const activeSectorDef = SECTORS.find((s) => s.id === activeSector);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <aside className="node-palette" onClick={(e) => e.stopPropagation()}>
        <div className="node-palette__header">
          <span>Add a step</span>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="node-palette__search">
          <Search size={15} className="node-palette__search-icon" />
          <input
            autoFocus
            className="node-palette__search-input"
            placeholder="Search nodes…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="node-palette__body">
          {!query.trim() && !activeSector ? (
            <div className="sector-list">
              {SECTORS.map((s) => {
                const count = items.filter((i) => i.sector === s.id).length;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className="sector-row"
                    onClick={() => setActiveSector(s.id)}
                  >
                    <span className="sector-row__icon">{s.icon}</span>
                    <span className="sector-row__text">
                      <span className="sector-row__title">{s.title}</span>
                      <span className="sector-row__desc">{s.description}</span>
                    </span>
                    <span className="sector-row__count">{count}</span>
                    <ArrowRight size={15} className="sector-row__arrow" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div>
              {activeSector && !query.trim() && (
                <button
                  type="button"
                  className="sector-back"
                  onClick={() => setActiveSector(null)}
                >
                  <ArrowLeft size={14} />
                  <span>{activeSectorDef?.title ?? 'Back'}</span>
                </button>
              )}

              {filteredItems.length === 0 ? (
                <div className="panel-empty">No matching nodes found.</div>
              ) : (
                <div className="sector-items">
                  {filteredItems.map((item) => (
                    <button
                      key={item.kind}
                      type="button"
                      className="palette-item"
                      onClick={() => onSelect(item.kind)}
                    >
                      {item.iconUrl ? (
                        <PluginIcon
                          name={item.title}
                          accent={item.accent}
                          iconUrl={item.iconUrl}
                          size={22}
                        />
                      ) : (
                        <span
                          className="palette-dot"
                          style={{ backgroundColor: item.accent }}
                        />
                      )}
                      <div>
                        <div className="palette-item__title">{item.title}</div>
                        <div className="palette-item__desc">{item.description}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
