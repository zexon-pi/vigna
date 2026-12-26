import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, Sparkles } from 'lucide-react';

export interface CommandAction {
  id: string;
  label: string;
  category?: string;
  hint?: string;
  run: () => void;
}

interface CommandPaletteProps {
  actions: CommandAction[];
  onAskAi?: (prompt: string) => Promise<void> | void;
}

export function CommandPalette({ actions, onAskAi }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [aiBusy, setAiBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQ('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return actions.slice(0, 24);
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(query) ||
        (a.category || '').toLowerCase().includes(query) ||
        (a.hint || '').toLowerCase().includes(query),
    );
  }, [actions, q]);

  const showAiOption = Boolean(onAskAi && q.trim().length >= 3);
  const totalItems = filtered.length + (showAiOption ? 1 : 0);

  useEffect(() => {
    setActiveIndex(0);
  }, [q]);

  const executeItem = async (idx: number) => {
    if (showAiOption && idx === 0 && onAskAi) {
      setAiBusy(true);
      try {
        await onAskAi(q.trim());
        setOpen(false);
      } finally {
        setAiBusy(false);
      }
      return;
    }
    const actionIdx = showAiOption ? idx - 1 : idx;
    const item = filtered[actionIdx];
    if (item) {
      item.run();
      setOpen(false);
    }
  };

  if (!open) return null;

  return (
    <div className="cmdk-overlay" onClick={() => setOpen(false)}>
      <div
        className="cmdk-panel vigna-cmdk-panel"
        role="dialog"
        aria-modal="true"
        aria-label="VIGNA Command Deck"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (totalItems > 0) setActiveIndex((i) => (i + 1) % totalItems);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (totalItems > 0) setActiveIndex((i) => (i - 1 + totalItems) % totalItems);
          } else if (e.key === 'Enter' && totalItems > 0) {
            e.preventDefault();
            void executeItem(activeIndex);
          }
        }}
      >
        <div className="cmdk-input-row">
          <Search size={16} style={{ color: '#c9ff3c', flexShrink: 0 }} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Jump to page, run workflow, or describe an automation to build..."
          />
          <kbd>ESC</kbd>
        </div>

        <div className="cmdk-list">
          {showAiOption && (
            <button
              type="button"
              className={`cmdk-item vigna-cmdk-ai-item ${activeIndex === 0 ? 'is-selected' : ''}`}
              disabled={aiBusy}
              onMouseEnter={() => setActiveIndex(0)}
              onClick={() => void executeItem(0)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Sparkles size={14} style={{ color: '#c9ff3c' }} />
                <span>
                  {aiBusy ? 'Building with Vigna AI...' : `Build with Vigna AI: "${q.trim()}"`}
                </span>
              </span>
              <span className="cmdk-hint">AI Generate</span>
            </button>
          )}

          {totalItems === 0 && <div className="cmdk-empty">No matching commands</div>}

          {filtered.map((a, idx) => {
            const itemIndex = showAiOption ? idx + 1 : idx;
            const isSelected = activeIndex === itemIndex;
            return (
              <button
                key={a.id}
                type="button"
                className={`cmdk-item ${isSelected ? 'is-selected' : ''}`}
                onMouseEnter={() => setActiveIndex(itemIndex)}
                onClick={() => void executeItem(itemIndex)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {a.category && <span className="vigna-cmdk-cat">{a.category}</span>}
                  <span>{a.label}</span>
                </span>
                <span className="cmdk-hint">
                  {a.hint || (isSelected ? <CornerDownLeft size={12} /> : '')}
                </span>
              </button>
            );
          })}
        </div>

        <div className="vigna-cmdk-footer">
          <span>↑↓ Navigate</span>
          <span>↵ Execute</span>
          <span>Type 3+ chars to build with Vigna AI</span>
          <span>Ctrl+K Toggle</span>
        </div>
      </div>
    </div>
  );
}
