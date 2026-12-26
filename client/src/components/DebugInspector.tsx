import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  RotateCcw,
  Search,
} from 'lucide-react';
import { detectType, type NodeExecutionResult } from '@automate/shared';

interface JsonTreeProps {
  data: unknown;
  searchQuery?: string;
  label?: string;
}

function JsonNode({
  name,
  value,
  searchQuery,
  depth = 0,
}: {
  name: string;
  value: unknown;
  searchQuery: string;
  depth?: number;
}) {
  const [open, setOpen] = useState(depth < 2);
  const isObj = value !== null && typeof value === 'object';
  const q = searchQuery.trim().toLowerCase();
  const isMatch =
    q !== '' &&
    (name.toLowerCase().includes(q) ||
      (!isObj && String(value).toLowerCase().includes(q)));

  if (!isObj) {
    return (
      <div
        className={`json-leaf ${isMatch ? 'json-leaf--match' : ''}`}
        style={{ paddingLeft: depth * 12 }}
      >
        <span className="json-key">{name}:</span>{' '}
        <span className={`json-val json-val--${typeof value}`}>
          {JSON.stringify(value)}
        </span>
      </div>
    );
  }

  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);

  return (
    <div style={{ paddingLeft: depth * 12 }}>
      <button
        type="button"
        className={`json-branch ${isMatch ? 'json-leaf--match' : ''}`}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        <span className="json-key">{name}</span>
        <span className="json-meta">
          {Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </button>
      {open &&
        entries.map(([k, v]) => (
          <JsonNode
            key={k}
            name={k}
            value={v}
            searchQuery={searchQuery}
            depth={depth + 1}
          />
        ))}
    </div>
  );
}

function JsonTreeViewer({ data, title }: { data: unknown; title: string }) {
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);

  const copyJson = () => {
    void navigator.clipboard?.writeText(JSON.stringify(data, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="json-viewer">
      <div className="json-viewer__bar">
        <span className="smart-map__heading" style={{ marginBottom: 0 }}>
          {title}
        </span>
        <div className="json-viewer__actions">
          <div className="json-search-wrap">
            <Search size={11} className="json-search-icon" />
            <input
              className="json-search-input"
              placeholder="Search JSON..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="chip"
            onClick={copyJson}
            title="Copy JSON"
          >
            {copied ? <Check size={11} /> : <Copy size={11} />}
          </button>
        </div>
      </div>
      <div className="json-tree-box">
        {data === undefined ? (
          <div className="var-box__empty">No data</div>
        ) : typeof data === 'object' && data !== null ? (
          <JsonNode name="root" value={data} searchQuery={search} />
        ) : (
          <pre className="exec-json">{JSON.stringify(data, null, 2)}</pre>
        )}
      </div>
    </div>
  );
}

interface DebugInspectorProps {
  trace?: NodeExecutionResult;
  upstreamNames: string[];
  executionId?: string;
  onRetryNode?: (executionId: string, nodeId: string) => Promise<void>;
}

export function DebugInspector({
  trace,
  upstreamNames,
  executionId,
  onRetryNode,
}: DebugInspectorProps) {
  const [retrying, setRetrying] = useState(false);

  const detectedOutputType = useMemo(
    () => (trace?.output !== undefined ? detectType(trace.output) : 'unknown'),
    [trace]
  );

  if (!trace) {
    return (
      <div className="panel-empty">
        No execution trace for this step yet. Click <strong>Debug</strong> or{' '}
        <strong>Execute</strong> to inspect live inputs, outputs, and errors.
      </div>
    );
  }

  return (
    <div className="debug-inspector">
      <div className="debug-meta-row">
        <span className={`chip ${trace.status === 'error' ? 'chip--err' : 'chip--active'}`}>
          {trace.status.toUpperCase()}
        </span>
        <span className="exec-step__time">
          Attempt #{trace.attempt ?? 1} · {trace.durationMs}ms
        </span>
      </div>

      {upstreamNames.length > 0 && (
        <div className="var-box__empty">
          Upstream: {upstreamNames.join(', ')}
        </div>
      )}

      {trace.status === 'error' && (
        <div className="debug-error-box">
          <div className="debug-error-box__title">
            <AlertCircle size={14} />
            <span>Failure in {trace.nodeLabel} ({trace.nodeId})</span>
          </div>
          <div className="exec-error">{trace.error}</div>
          {trace.suggestedFix && (
            <div className="debug-fix">
              <strong>Suggested Fix:</strong> {trace.suggestedFix}
            </div>
          )}
          {trace.errorStack && (
            <details className="debug-stack">
              <summary>Stack Trace</summary>
              <pre className="exec-json exec-json--err">{trace.errorStack}</pre>
            </details>
          )}
          {executionId && onRetryNode && (
            <button
              type="button"
              className="btn btn--primary"
              disabled={retrying}
              onClick={async () => {
                setRetrying(true);
                try {
                  await onRetryNode(executionId, trace.nodeId);
                } finally {
                  setRetrying(false);
                }
              }}
            >
              <RotateCcw size={13} /> {retrying ? 'Retrying...' : 'Retry Failed Node'}
            </button>
          )}
        </div>
      )}

      <JsonTreeViewer data={trace.input} title="Input JSON" />

      {trace.mappedInput && (
        <JsonTreeViewer data={trace.mappedInput} title="Resolved Smart Mappings" />
      )}

      {trace.output !== undefined && (
        <JsonTreeViewer
          data={trace.output}
          title={`Output JSON (${detectedOutputType})`}
        />
      )}
    </div>
  );
}
