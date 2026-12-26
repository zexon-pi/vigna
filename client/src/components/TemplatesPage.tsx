import { useMemo, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { WORKFLOW_TEMPLATES, type WorkflowTemplate } from '../templates';

interface TemplatesPageProps {
  onUseTemplate: (tpl: WorkflowTemplate) => Promise<void>;
}

function inferCategory(tpl: WorkflowTemplate): string {
  const hay = `${tpl.name} ${tpl.description} ${tpl.nodes.map((n) => n.data.kind).join(' ')}`.toLowerCase();
  if (hay.includes('ai') || hay.includes('gemini') || hay.includes('openai') || hay.includes('agent')) return 'AI';
  if (hay.includes('discord') || hay.includes('slack') || hay.includes('telegram') || hay.includes('email') || hay.includes('youtube')) {
    return 'Marketing';
  }
  if (hay.includes('notion') || hay.includes('sheet') || hay.includes('airtable')) return 'Productivity';
  return 'Automation';
}

export function TemplatesPage({ onUseTemplate }: TemplatesPageProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [busyName, setBusyName] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const categories = ['All', 'Automation', 'AI', 'Productivity', 'Marketing'];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return WORKFLOW_TEMPLATES.filter((tpl) => {
      if (category !== 'All' && inferCategory(tpl) !== category) return false;
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        (tpl.description || '').toLowerCase().includes(q) ||
        tpl.nodes.some((n) => n.data.label.toLowerCase().includes(q))
      );
    });
  }, [query, category]);

  const handleUse = async (tpl: WorkflowTemplate) => {
    setBusyName(tpl.name);
    setActionError('');
    try {
      await onUseTemplate(tpl);
    } catch {
      setActionError('Could not create the workflow from this template. Please try again.');
    } finally {
      setBusyName(null);
    }
  };

  return (
    <div className="vigna-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">Templates</h1>
          <p className="vigna-page__subtitle">
            Start with a proven workflow template ({WORKFLOW_TEMPLATES.length} ready-to-run flows).
          </p>
        </div>
      </div>

      {actionError && <p className="vigna-action-error" role="alert">{actionError}</p>}

      <div className="vigna-search-bar">
        <Search size={15} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search templates..."
          aria-label="Search templates"
        />
      </div>

      <div className="vigna-pills" role="tablist" aria-label="Template categories">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            className={`vigna-pill ${category === cat ? 'is-active' : ''}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="vigna-templates-grid">
        {filtered.map((tpl) => (
          <article key={tpl.name} className="vigna-tpl-card">
            <div className="vigna-tpl-flow">
              {tpl.nodes.slice(0, 4).map((node, idx) => (
                <div key={node.id} className="vigna-tpl-flow__step">
                  <span className="vigna-tpl-flow__chip">{node.data.label}</span>
                  {idx < Math.min(tpl.nodes.length, 4) - 1 && (
                    <ArrowRight size={12} className="vigna-ai-flow-arrow" />
                  )}
                </div>
              ))}
              {tpl.nodes.length > 4 && (
                <span className="vigna-tpl-flow__more">+{tpl.nodes.length - 4}</span>
              )}
            </div>

            <div>
              <h3 className="vigna-int-card__name">{tpl.name}</h3>
              <p className="vigna-int-card__desc">{tpl.description}</p>
            </div>

            <div className="vigna-tpl-card__footer">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="vigna-tpl-badge">{inferCategory(tpl)}</span>
                <span className="vigna-badge-pill">{tpl.nodes.length} steps</span>
              </div>
              <button
                type="button"
                className="vigna-tpl-use-btn"
                disabled={busyName === tpl.name}
                onClick={() => void handleUse(tpl)}
              >
                <span>{busyName === tpl.name ? 'Creating...' : 'Use Template'}</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </article>
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="vigna-empty-state">No templates match "{query}".</div>
      )}
    </div>
  );
}
