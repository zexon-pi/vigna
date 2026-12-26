import { useEffect, useRef, useState } from 'react';
import { Copy, Check, FlaskConical, Pin, Play, Plus, Radio, Sparkles, Trash2 } from 'lucide-react';
import type {
  AggregateActionConfig,
  ApprovalActionConfig,
  CodeActionConfig,
  ConditionActionConfig,
  Credential,
  CronTriggerConfig,
  DelayActionConfig,
  DatabaseTriggerConfig,
  EmailTriggerConfig,
  FileTriggerConfig,
  FieldMappingRule,
  FileActionConfig,
  FilterActionConfig,
  FormatterActionConfig,
  HttpActionConfig,
  LoopActionConfig,
  ManualTriggerConfig,
  MergeActionConfig,
  NodeConfig,
  NodeExecutionResult,
  PluginDefinition,
  PluginNodeConfig,
  RssTriggerConfig,
  SetActionConfig,
  SplitOutActionConfig,
  StickyNoteConfig,
  StopActionConfig,
  SubWorkflowActionConfig,
  SwitchActionConfig,
  VignaAiActionConfig,
  WebhookResponseActionConfig,
  WebhookTriggerConfig,
  Workflow,
  WorkflowNode,
} from '@automate/shared';
import { api } from '../api';
import { SmartMappingPanel } from './SmartMappingPanel';
import { DebugInspector } from './DebugInspector';

interface NodeInspectorProps {
  node: WorkflowNode | null;
  plugins: PluginDefinition[];
  credentials: Credential[];
  workflows?: Workflow[];
  upstreamNodes?: WorkflowNode[];
  previousOutput?: unknown;
  currentOutput?: unknown;
  nodeTrace?: NodeExecutionResult;
  executionId?: string;
  onRunWorkflow?: () => void;
  onTestStep?: (nodeId: string) => Promise<void>;
  onRetryNode?: (executionId: string, nodeId: string) => Promise<void>;
  onChange: (
    nodeId: string,
    label: string,
    config: NodeConfig,
    meta?: {
      credentialId?: string;
      retryCount?: number;
      pinnedOutput?: unknown;
      mappings?: FieldMappingRule[];
    }
  ) => void;
  onDelete: (nodeId: string) => void;
}

const CRON_OPTIONS = [
  { label: 'Every minute', expr: '* * * * *' },
  { label: 'Every 5 minutes', expr: '*/5 * * * *' },
  { label: 'Every 15 minutes', expr: '*/15 * * * *' },
  { label: 'Every hour', expr: '0 * * * *' },
  { label: 'Every day at 9:00 AM', expr: '0 9 * * *' },
  { label: 'Every Monday at 9:00 AM', expr: '0 9 * * 1' },
];

function matchCronField(part: string, value: number): boolean {
  return part.split(',').some((token) => {
    const t = token.trim();
    if (t === '*') return true;
    if (t.startsWith('*/')) {
      const step = Number(t.slice(2));
      return Number.isFinite(step) && step > 0 && value % step === 0;
    }
    if (t.includes('-')) {
      const [a, b] = t.split('-').map(Number);
      return Number.isFinite(a) && Number.isFinite(b) && value >= a && value <= b;
    }
    return Number(t) === value;
  });
}

function getNextCronRuns(expression: string, count = 3): string[] {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) return [];
  const [minF, hourF, domF, monF, dowF] = parts;
  const runs: string[] = [];
  const cursor = new Date();
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  for (let i = 0; i < 60 * 24 * 14 && runs.length < count; i++) {
    if (
      matchCronField(minF, cursor.getMinutes()) &&
      matchCronField(hourF, cursor.getHours()) &&
      matchCronField(domF, cursor.getDate()) &&
      matchCronField(monF, cursor.getMonth() + 1) &&
      matchCronField(dowF, cursor.getDay())
    ) {
      runs.push(cursor.toLocaleString());
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  return runs;
}

const NODE_HINTS: Record<string, string> = {
  'trigger:manual': 'Start this workflow anytime by clicking Run Now. Define sample test data below.',
  'trigger:webhook': 'Starts automatically whenever an external app sends an HTTP request to this URL.',
  'trigger:cron': 'Runs this workflow automatically on a repeating schedule when Active is turned on.',
  'trigger:chat': 'Starts when you send a message in the Open Chat panel.',
  'action:http': 'Fetch data from or send data to any API or website.',
  'action:code': 'Transform or reshape data using a short JavaScript snippet.',
  'action:condition': 'Split the workflow into True or False paths based on a rule.',
  'action:delay': 'Wait for a short period before continuing to the next step.',
  'action:loop': 'Extract an array field to process items in sequence.',
  'action:merge': 'Combine inputs from multiple branches into one payload.',
  'action:filter': 'Keep only array items matching a condition.',
  'action:switch': 'Route execution to Case 1, Case 2, or Default based on a field.',
  'action:subworkflow': 'Run another saved workflow and pass its output forward.',
  'action:file': 'Read or write JSON/text files in server data/files.',
  'action:webhook-response': 'Return a custom HTTP status, content type, and body to the webhook caller.',
  'ui:sticky-note': 'Document parts of your workflow with a colored sticky note.',
  'action:stop': 'Halt this branch cleanly or stop execution with an error.',
  'action:approval': 'Pause the workflow and wait for a human to Approve or Reject in Logs.',
};

function extractPaths(obj: unknown, prefix = '', depth = 0): Array<{ path: string; preview: string }> {
  if (depth > 10 || obj === null || obj === undefined) return [];
  if (typeof obj !== 'object') return [];
  const results: Array<{ path: string; preview: string }> = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      results.push(...extractPaths(v, full, depth + 1));
    } else {
      const str = Array.isArray(v) ? `[${v.length} items]` : String(v);
      results.push({ path: full, preview: str.slice(0, 24) });
    }
  }
  return results.slice(0, 14);
}

function KeyValueEditor({
  jsonValue,
  onChangeJson,
  addLabel,
}: {
  jsonValue: string;
  onChangeJson: (next: string) => void;
  addLabel: string;
}) {
  const [rawMode, setRawMode] = useState(false);
  let pairs: Array<[string, string]> = [];
  let parseError = false;
  try {
    const parsed = jsonValue.trim() ? JSON.parse(jsonValue) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      pairs = Object.entries(parsed).map(([k, v]) => [k, String(v ?? '')]);
    }
  } catch {
    parseError = true;
  }

  const commitPairs = (nextPairs: Array<[string, string]>) => {
    const obj: Record<string, string> = {};
    for (const [k, v] of nextPairs) {
      if (k.trim()) obj[k.trim()] = v;
    }
    onChangeJson(JSON.stringify(obj, null, 2));
  };

  if (rawMode || parseError) {
    return (
      <div>
        <div className="kv-header">
          <button
            type="button"
            className="link-btn"
            onClick={() => setRawMode(false)}
            disabled={parseError}
          >
            {parseError ? 'Invalid JSON (fix to use simple mode)' : 'Switch to Simple Key-Value'}
          </button>
        </div>
        <textarea
          className="field-textarea code"
          rows={4}
          value={jsonValue}
          onChange={(e) => onChangeJson(e.target.value)}
        />
      </div>
    );
  }

  return (
    <div className="kv-editor">
      {pairs.map(([k, v], idx) => (
        <div key={`kv-${idx}`} className="kv-row">
          <input
            className="field-input"
            placeholder="Key"
            value={k}
            onChange={(e) => {
              const next = [...pairs];
              next[idx] = [e.target.value, v];
              commitPairs(next);
            }}
          />
          <input
            className="field-input"
            placeholder="Value (or {{field}})"
            value={v}
            onChange={(e) => {
              const next = [...pairs];
              next[idx] = [k, e.target.value];
              commitPairs(next);
            }}
          />
          <button
            type="button"
            className="btn btn--ghost kv-del"
            onClick={() => commitPairs(pairs.filter((_, i) => i !== idx))}
            title="Remove"
          >
            ×
          </button>
        </div>
      ))}
      <div className="kv-footer">
        <button
          type="button"
          className="chip"
          onClick={() => commitPairs([...pairs, ['', '']])}
        >
          <Plus size={11} /> {addLabel}
        </button>
        <button type="button" className="link-btn" onClick={() => setRawMode(true)}>
          Edit raw JSON
        </button>
      </div>
    </div>
  );
}

export function NodeInspector({
  node,
  plugins,
  credentials,
  workflows = [],
  upstreamNodes = [],
  previousOutput,
  currentOutput,
  nodeTrace,
  executionId,
  onRunWorkflow,
  onTestStep,
  onRetryNode,
  onChange,
  onDelete,
}: NodeInspectorProps) {
  const [subTab, setSubTab] = useState<'params' | 'mapping' | 'debug'>('params');
  const [copied, setCopied] = useState(false);
  const [copiedVar, setCopiedVar] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [capturedWebhook, setCapturedWebhook] = useState<unknown>(null);
  const [sendingWebhook, setSendingWebhook] = useState(false);
  const [webhookTestReply, setWebhookTestReply] = useState<string | null>(null);
  const [testingStep, setTestingStep] = useState(false);
  const [installedOllamaModels, setInstalledOllamaModels] = useState<string[]>([]);

  useEffect(() => {
    void api
      .getAiStatus()
      .then((s) => {
        if (Array.isArray(s.installedModels)) {
          setInstalledOllamaModels(s.installedModels);
        }
      })
      .catch(() => {});
  }, [node?.id]);
  const lastFocusedRef = useRef<{
    key: string;
    el: HTMLInputElement | HTMLTextAreaElement;
  } | null>(null);

  if (!node) {
    return (
      <div className="panel-empty">
        <strong>Click any step</strong> on the canvas to edit its options, or click{' '}
        <strong>+</strong> on a node to add the next step.
      </div>
    );
  }

  const { label, kind, config } = node.data;
  const plugin = kind.startsWith('plugin:')
    ? plugins.find((p) => p.id === kind.slice('plugin:'.length))
    : undefined;

  const updateConfig = (patch: Partial<NodeConfig>) => {
    onChange(node.id, label, { ...config, ...patch } as NodeConfig);
  };

  const inputPaths = extractPaths(previousOutput);

  const handleInsertVariable = (varPath: string) => {
    const token = `{{${varPath}}}`;
    const focused = lastFocusedRef.current;
    if (focused && focused.el && document.contains(focused.el)) {
      const start = focused.el.selectionStart ?? focused.el.value.length;
      const end = focused.el.selectionEnd ?? focused.el.value.length;
      const nextVal =
        focused.el.value.slice(0, start) + token + focused.el.value.slice(end);
      updateConfig({ [focused.key]: nextVal });
    } else {
      void navigator.clipboard?.writeText(token);
      setCopiedVar(varPath);
      setTimeout(() => setCopiedVar(null), 1200);
    }
  };

  const trackFocus =
    (key: string) =>
    (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      lastFocusedRef.current = { key, el: e.currentTarget };
    };

  const copyWebhookUrl = (slug: string) => {
    const url = `${window.location.origin}/webhook/${slug}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const hint = plugin?.description ?? NODE_HINTS[kind] ?? '';
  const isTrigger = kind.startsWith('trigger:');

  return (
    <div className="inspector">
      <div className="subtabs">
        <button
          type="button"
          className={`chip ${subTab === 'params' ? 'chip--active' : ''}`}
          onClick={() => setSubTab('params')}
        >
          Parameters
        </button>
        {!isTrigger && (
          <button
            type="button"
            className={`chip ${subTab === 'mapping' ? 'chip--active' : ''}`}
            onClick={() => setSubTab('mapping')}
          >
            Mapping ({node.data.mappings?.length ?? 0})
          </button>
        )}
        <button
          type="button"
          className={`chip ${subTab === 'debug' ? 'chip--active' : ''}`}
          onClick={() => setSubTab('debug')}
        >
          Debug {nodeTrace?.status === 'error' ? '!' : ''}
        </button>
      </div>

      {subTab === 'debug' ? (
        <DebugInspector
          trace={nodeTrace}
          upstreamNames={upstreamNodes.map((n) => n.data.label)}
          executionId={executionId}
          onRetryNode={onRetryNode}
        />
      ) : !isTrigger && subTab === 'mapping' ? (
        <SmartMappingPanel
          node={node}
          upstreamNodes={upstreamNodes}
          plugins={plugins}
          previousOutput={previousOutput}
          onChangeMappings={(mappings) =>
            onChange(node.id, label, config, {
              credentialId: node.data.credentialId,
              retryCount: node.data.retryCount,
              pinnedOutput: node.data.pinnedOutput,
              mappings,
            })
          }
        />
      ) : (
        <>
          {hint && <div className="inspector__hint">{hint}</div>}

      <div className="inspector__section">
        <label className="field-label">Step Name</label>
        <input
          className="field-input"
          value={label}
          onChange={(e) => onChange(node.id, e.target.value, config)}
        />
      </div>

      {!kind.startsWith('trigger:') && (
        <div className="var-box">
          <div className="var-box__title">
            <Sparkles size={12} />
            <span>Data from previous step</span>
          </div>
          {inputPaths.length > 0 ? (
            <div className="var-chips">
              {inputPaths.map((p) => (
                <button
                  key={p.path}
                  type="button"
                  className="var-chip"
                  onClick={() => handleInsertVariable(p.path)}
                  title={`Click to insert {{${p.path}}} (last value: ${p.preview})`}
                >
                  <span className="var-chip__key">{p.path}</span>
                  <span className="var-chip__val">
                    {copiedVar === p.path ? 'Copied!' : p.preview}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="var-box__empty">
              Run the workflow once to see clickable data fields here.
            </div>
          )}
        </div>
      )}

      {kind === 'trigger:manual' && (
        <div className="inspector__section">
          <label className="field-label">Test Input Data (JSON)</label>
          <textarea
            className="field-textarea code"
            rows={6}
            value={(config as ManualTriggerConfig).payloadJson ?? ''}
            onChange={(e) => updateConfig({ payloadJson: e.target.value })}
            placeholder='{"user": "Alice", "score": 90}'
          />
        </div>
      )}

      {kind === 'trigger:webhook' && (() => {
        const cfg = config as WebhookTriggerConfig;
        const fullUrl = `${window.location.origin}/webhook/${cfg.slug}`;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Allowed HTTP Method</label>
              <select
                className="field-input"
                value={cfg.method || 'ALL'}
                onChange={(e) =>
                  updateConfig({ method: e.target.value as WebhookTriggerConfig['method'] })
                }
              >
                <option value="ALL">Any Method (GET, POST, etc.)</option>
                <option value="POST">POST (most common)</option>
                <option value="GET">GET</option>
                <option value="PUT">PUT</option>
                <option value="DELETE">DELETE</option>
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Path Name</label>
              <input
                className="field-input"
                value={cfg.slug}
                onChange={(e) => updateConfig({ slug: e.target.value.replace(/\s+/g, '-') })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Your Webhook URL (turn Active ON)</label>
              <div className="copy-row">
                <input className="field-input code" readOnly value={fullUrl} />
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => copyWebhookUrl(cfg.slug)}
                  title="Copy URL"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </div>
            <div className="inspector__section">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={listening}
                  onClick={async () => {
                    setListening(true);
                    setCapturedWebhook(null);
                    for (let i = 0; i < 15; i++) {
                      const res = await api.pollWebhookTest(cfg.slug);
                      if (res.received) {
                        setCapturedWebhook(res.payload);
                        break;
                      }
                      await new Promise((r) => setTimeout(r, 1000));
                    }
                    setListening(false);
                  }}
                >
                  <Radio size={13} />
                  {listening ? 'Listening (send request now)...' : 'Listen for Test Event'}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={sendingWebhook || !cfg.slug}
                  onClick={async () => {
                    setSendingWebhook(true);
                    setWebhookTestReply(null);
                    try {
                      const method = cfg.method && cfg.method !== 'ALL' ? cfg.method : 'POST';
                      const res = await fetch(`/webhook/${encodeURIComponent(cfg.slug)}`, {
                        method,
                        ...(method !== 'GET'
                          ? {
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ test: true, source: 'vigna-inspector', timestamp: new Date().toISOString() }),
                            }
                          : {}),
                      });
                      const text = await res.text();
                      setWebhookTestReply(`${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
                    } catch (err) {
                      setWebhookTestReply(`Error: ${err instanceof Error ? err.message : String(err)}`);
                    } finally {
                      setSendingWebhook(false);
                    }
                  }}
                >
                  <Play size={13} />
                  {sendingWebhook ? 'Sending...' : 'Send Test Webhook'}
                </button>
              </div>
              {webhookTestReply && (
                <pre className="exec-json" style={{ marginTop: 8 }}>
                  {webhookTestReply}
                </pre>
              )}
              {capturedWebhook !== null && (
                <pre className="exec-json" style={{ marginTop: 8 }}>
                  {JSON.stringify(capturedWebhook, null, 2)}
                </pre>
              )}
            </div>
          </>
        );
      })()}

      {kind === 'trigger:cron' && (() => {
        const cfg = config as CronTriggerConfig;
        const matchedPreset = CRON_OPTIONS.find((o) => o.expr === cfg.expression);
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">How often should this run?</label>
              <select
                className="field-input"
                value={matchedPreset ? matchedPreset.expr : '__custom__'}
                onChange={(e) => {
                  if (e.target.value !== '__custom__') {
                    updateConfig({ expression: e.target.value });
                  }
                }}
              >
                {CRON_OPTIONS.map((o) => (
                  <option key={o.expr} value={o.expr}>
                    {o.label}
                  </option>
                ))}
                <option value="__custom__">Custom schedule...</option>
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Cron Expression</label>
              <input
                className="field-input code"
                value={cfg.expression}
                onChange={(e) => updateConfig({ expression: e.target.value })}
                placeholder="*/5 * * * *"
              />
              {(() => {
                const nextRuns = getNextCronRuns(cfg.expression || '*/5 * * * *', 3);
                if (nextRuns.length === 0) {
                  return <div className="field-hint">Invalid cron format (expected 5 fields: min hour day month weekday)</div>;
                }
                return (
                  <div className="field-hint" style={{ marginTop: 6 }}>
                    <strong>Next scheduled runs:</strong>
                    <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                      {nextRuns.map((ts) => (
                        <li key={ts}>{ts}</li>
                      ))}
                    </ul>
                  </div>
                );
              })()}
            </div>
          </>
        );
      })()}

      {kind === 'action:http' && (() => {
        const cfg = config as HttpActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Method &amp; URL</label>
              <div className="http-row">
                <select
                  className="field-input http-method"
                  value={cfg.method}
                  onChange={(e) =>
                    updateConfig({ method: e.target.value as HttpActionConfig['method'] })
                  }
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="DELETE">DELETE</option>
                </select>
                <input
                  className="field-input code"
                  value={cfg.url}
                  onFocus={trackFocus('url')}
                  onChange={(e) => updateConfig({ url: e.target.value })}
                  placeholder="https://api.example.com/..."
                />
              </div>
            </div>
            <div className="inspector__section">
              <label className="field-label">Headers</label>
              <KeyValueEditor
                jsonValue={cfg.headersJson ?? '{}'}
                onChangeJson={(next) => updateConfig({ headersJson: next })}
                addLabel="Add Header"
              />
            </div>
            {cfg.method !== 'GET' && (
              <div className="inspector__section">
                <label className="field-label">Body Fields</label>
                <KeyValueEditor
                  jsonValue={cfg.bodyJson ?? '{}'}
                  onChangeJson={(next) => updateConfig({ bodyJson: next })}
                  addLabel="Add Field"
                />
              </div>
            )}
          </>
        );
      })()}

      {kind === 'action:code' && (
        <div className="inspector__section">
          <label className="field-label">JavaScript Code (use `input`, `return` result)</label>
          <textarea
            className="field-textarea code"
            rows={9}
            value={(config as CodeActionConfig).code}
            onChange={(e) => updateConfig({ code: e.target.value })}
          />
        </div>
      )}

      {kind === 'action:condition' && (() => {
        const cfg = config as ConditionActionConfig;
        return (
          <div className="condition-card">
            <div className="condition-card__label">If the incoming value...</div>
            <div className="inspector__section">
              <label className="field-label">Field Name</label>
              <input
                className="field-input code"
                value={cfg.field}
                onFocus={trackFocus('field')}
                onChange={(e) => updateConfig({ field: e.target.value })}
                placeholder="e.g. tier or status"
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Condition</label>
              <select
                className="field-input"
                value={cfg.operator}
                onChange={(e) =>
                  updateConfig({ operator: e.target.value as ConditionActionConfig['operator'] })
                }
              >
                <option value="equals">is equal to</option>
                <option value="not_equals">is not equal to</option>
                <option value="contains">contains</option>
                <option value="gt">is greater than</option>
                <option value="lt">is less than</option>
                <option value="exists">exists (is not empty)</option>
              </select>
            </div>
            {cfg.operator !== 'exists' && (
              <div className="inspector__section">
                <label className="field-label">Value</label>
                <input
                  className="field-input"
                  value={cfg.value}
                  onFocus={trackFocus('value')}
                  onChange={(e) => updateConfig({ value: e.target.value })}
                />
              </div>
            )}
            <div className="condition-card__note">
              Matches → <span className="wf-status--ok">true</span> branch · Otherwise →{' '}
              <span className="wf-status--err">false</span> branch
            </div>
          </div>
        );
      })()}

      {kind === 'action:delay' && (
        <div className="inspector__section">
          <label className="field-label">Wait Time (milliseconds)</label>
          <input
            type="number"
            className="field-input"
            min={0}
            max={30000}
            value={(config as DelayActionConfig).delayMs}
            onChange={(e) => updateConfig({ delayMs: Number(e.target.value) })}
          />
        </div>
      )}

      {kind === 'trigger:rss' && (() => {
        const cfg = config as RssTriggerConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">RSS / Atom Feed URL</label>
              <input
                className="field-input"
                placeholder="https://example.com/feed.xml"
                value={cfg.feedUrl || ''}
                onChange={(e) => updateConfig({ feedUrl: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Max Items</label>
              <input
                type="number"
                className="field-input"
                min={1}
                max={25}
                value={cfg.maxItems ?? 5}
                onChange={(e) => updateConfig({ maxItems: Number(e.target.value) })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'trigger:email' && (() => {
        const cfg = config as EmailTriggerConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Inbox Alias</label>
              <input
                className="field-input"
                value={cfg.inboxAlias || ''}
                onChange={(e) => updateConfig({ inboxAlias: e.target.value })}
              />
              <div className="cred-row__meta" style={{ marginTop: 4 }}>
                POST JSON to <code>/api/email-trigger/{cfg.inboxAlias || 'inbox'}</code>
              </div>
            </div>
            <div className="inspector__section">
              <label className="field-label">Subject Filter (optional)</label>
              <input
                className="field-input"
                placeholder="e.g. Invoice"
                value={cfg.subjectFilter || ''}
                onChange={(e) => updateConfig({ subjectFilter: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'trigger:file' && (() => {
        const cfg = config as FileTriggerConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Filename</label>
              <input
                className="field-input"
                placeholder="input.json"
                value={cfg.filename || ''}
                onChange={(e) => updateConfig({ filename: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'trigger:database' && (() => {
        const cfg = config as DatabaseTriggerConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">SQLite Database Path</label>
              <input
                className="field-input"
                placeholder="data.db"
                value={cfg.databasePath || ''}
                onChange={(e) => updateConfig({ databasePath: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">SQL Query</label>
              <textarea
                className="field-input"
                rows={4}
                placeholder="SELECT * FROM items LIMIT 10"
                value={cfg.query || ''}
                onChange={(e) => updateConfig({ query: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'action:formatter' && (() => {
        const cfg = config as FormatterActionConfig;
        const ops =
          cfg.mode === 'date'
            ? ['iso', 'date_only', 'timestamp']
            : cfg.mode === 'number'
              ? ['round', 'add', 'multiply']
              : ['uppercase', 'lowercase', 'trim', 'split', 'replace'];
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Format Type</label>
              <select
                className="field-input"
                value={cfg.mode || 'text'}
                onChange={(e) =>
                  updateConfig({
                    mode: e.target.value as FormatterActionConfig['mode'],
                    operation:
                      e.target.value === 'date'
                        ? 'iso'
                        : e.target.value === 'number'
                          ? 'round'
                          : 'uppercase',
                  })
                }
              >
                <option value="text">Text</option>
                <option value="date">Date / Time</option>
                <option value="number">Number / Math</option>
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Operation</label>
              <select
                className="field-input"
                value={cfg.operation || ops[0]}
                onChange={(e) => updateConfig({ operation: e.target.value })}
              >
                {ops.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Input Field</label>
              <input
                className="field-input"
                placeholder="e.g. title"
                value={cfg.field || ''}
                onChange={(e) => updateConfig({ field: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Output Field</label>
              <input
                className="field-input"
                placeholder="formatted"
                value={cfg.outputField || 'formatted'}
                onChange={(e) => updateConfig({ outputField: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'action:set' && (() => {
        const cfg = config as SetActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Fields JSON (supports {'{{field}}'})</label>
              <textarea
                className="field-textarea code"
                rows={5}
                value={cfg.fieldsJson || '{}'}
                onChange={(e) => updateConfig({ fieldsJson: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={Boolean(cfg.keepOnlySet)}
                  onChange={(e) => updateConfig({ keepOnlySet: e.target.checked })}
                />
                Keep Only Set Fields
              </label>
            </div>
          </>
        );
      })()}

      {kind === 'action:split-out' && (
        <div className="inspector__section">
          <label className="field-label">Array Field to Split</label>
          <input
            className="field-input"
            placeholder="e.g. items or videos"
            value={(config as SplitOutActionConfig).fieldToSplit || ''}
            onChange={(e) => updateConfig({ fieldToSplit: e.target.value })}
          />
        </div>
      )}

      {kind === 'action:aggregate' && (() => {
        const cfg = config as AggregateActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Field to Collect (optional)</label>
              <input
                className="field-input"
                placeholder="e.g. title (blank = entire items)"
                value={cfg.fieldToAggregate || ''}
                onChange={(e) => updateConfig({ fieldToAggregate: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Output Field Name</label>
              <input
                className="field-input"
                placeholder="items"
                value={cfg.outputField || 'items'}
                onChange={(e) => updateConfig({ outputField: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'action:vigna-ai' && (() => {
        const cfg = config as VignaAiActionConfig;
        const operations = [
          { value: 'summarize', label: 'Summarize text' },
          { value: 'extract', label: 'Extract entities (emails, phones, links)' },
          { value: 'classify', label: 'Classify (urgent, billing, support, sales)' },
          { value: 'draft', label: 'Draft a reply' },
          { value: 'translate', label: 'Translate text' },
        ];
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">AI Operation</label>
              <select
                className="field-input"
                value={cfg.operation}
                onChange={(e) => updateConfig({ operation: e.target.value })}
              >
                {operations.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Input Field (e.g. body, message, text)</label>
              <input
                className="field-input code"
                value={cfg.inputField}
                onChange={(e) => updateConfig({ inputField: e.target.value })}
                placeholder="body"
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Output Field Name</label>
              <input
                className="field-input"
                value={cfg.outputField}
                onChange={(e) => updateConfig({ outputField: e.target.value })}
                placeholder="vignaAiOutput"
              />
            </div>
            {cfg.operation === 'translate' && (
              <div className="inspector__section">
                <label className="field-label">Target Language (es, fr, de, en)</label>
                <input
                  className="field-input"
                  value={cfg.targetLanguage ?? 'en'}
                  onChange={(e) => updateConfig({ targetLanguage: e.target.value })}
                  placeholder="es"
                />
              </div>
            )}
          </>
        );
      })()}

      {kind === 'action:loop' && (
        <div className="inspector__section">
          <label className="field-label">Array Field Path (e.g. `items` or `data.users`)</label>
          <input
            className="field-input code"
            value={(config as LoopActionConfig).itemsField ?? 'items'}
            onFocus={trackFocus('itemsField')}
            onChange={(e) => updateConfig({ itemsField: e.target.value })}
          />
        </div>
      )}

      {kind === 'action:merge' && (
        <div className="inspector__section">
          <label className="field-label">Merge Mode</label>
          <select
            className="field-input"
            value={(config as MergeActionConfig).mode ?? 'append'}
            onChange={(e) =>
              updateConfig({ mode: e.target.value as MergeActionConfig['mode'] })
            }
          >
            <option value="append">Append as array</option>
            <option value="combine">Combine object fields</option>
          </select>
        </div>
      )}

      {kind === 'action:filter' && (() => {
        const cfg = config as FilterActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Filter Mode</label>
              <select
                className="field-input"
                value={cfg.mode ?? 'condition'}
                onChange={(e) =>
                  updateConfig({ mode: e.target.value as FilterActionConfig['mode'] })
                }
              >
                <option value="condition">Condition</option>
                <option value="semantic">AI semantic relevance</option>
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Array Field Path</label>
              <input
                className="field-input code"
                value={cfg.itemsField ?? 'items'}
                onChange={(e) => updateConfig({ itemsField: e.target.value })}
              />
            </div>
            {cfg.mode === 'semantic' ? (
              <>
                <div className="inspector__section">
                  <label className="field-label">Original Topic Field</label>
                  <input
                    className="field-input code"
                    value={cfg.topicField ?? 'query'}
                    onChange={(e) => updateConfig({ topicField: e.target.value })}
                    placeholder="query"
                  />
                </div>
                <div className="inspector__section">
                  <label className="field-label">Topic Override (optional)</label>
                  <input
                    className="field-input"
                    value={cfg.topic ?? ''}
                    onChange={(e) => updateConfig({ topic: e.target.value })}
                    placeholder="Leave blank to use the topic field"
                  />
                </div>
                <div className="inspector__section">
                  <label className="field-label">Minimum Relevance Score</label>
                  <input
                    type="number"
                    min={75}
                    max={100}
                    className="field-input"
                    value={cfg.threshold ?? 75}
                    onChange={(e) => updateConfig({ threshold: Number(e.target.value) })}
                  />
                  <p className="inspector__hint">Scores below 75 are rejected. The configured VIGNA AI model evaluates title, description, channel, and metadata.</p>
                </div>
              </>
            ) : (
              <>
                <div className="inspector__section">
                  <label className="field-label">Item Field to Check</label>
                  <input
                    className="field-input code"
                    value={cfg.field ?? ''}
                    onChange={(e) => updateConfig({ field: e.target.value })}
                  />
                </div>
                <div className="inspector__section">
                  <label className="field-label">Operator</label>
                  <select
                    className="field-input"
                    value={cfg.operator ?? 'equals'}
                    onChange={(e) =>
                      updateConfig({ operator: e.target.value as FilterActionConfig['operator'] })
                    }
                  >
                    <option value="equals">equals</option>
                    <option value="not_equals">not_equals</option>
                    <option value="contains">contains</option>
                    <option value="gt">greater than</option>
                    <option value="lt">less than</option>
                    <option value="exists">exists</option>
                  </select>
                </div>
                <div className="inspector__section">
                  <label className="field-label">Value</label>
                  <input
                    className="field-input"
                    value={cfg.value ?? ''}
                    onChange={(e) => updateConfig({ value: e.target.value })}
                  />
                </div>
              </>
            )}
          </>
        );
      })()}

      {kind === 'action:switch' && (() => {
        const cfg = config as SwitchActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Field to Route On</label>
              <input
                className="field-input code"
                value={cfg.field ?? ''}
                onChange={(e) => updateConfig({ field: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Case 1 Value (top handle)</label>
              <input
                className="field-input"
                value={cfg.case1 ?? ''}
                onChange={(e) => updateConfig({ case1: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Case 2 Value (middle handle)</label>
              <input
                className="field-input"
                value={cfg.case2 ?? ''}
                onChange={(e) => updateConfig({ case2: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'action:subworkflow' && (
        <div className="inspector__section">
          <label className="field-label">Target Workflow</label>
          <select
            className="field-input"
            value={(config as SubWorkflowActionConfig).workflowId ?? ''}
            onChange={(e) => updateConfig({ workflowId: e.target.value })}
          >
            <option value="">-- Select a workflow --</option>
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {kind === 'action:file' && (() => {
        const cfg = config as FileActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Operation</label>
              <select
                className="field-input"
                value={cfg.operation ?? 'write'}
                onChange={(e) =>
                  updateConfig({ operation: e.target.value as FileActionConfig['operation'] })
                }
              >
                <option value="write">Write File</option>
                <option value="read">Read File</option>
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Filename</label>
              <input
                className="field-input code"
                value={cfg.filename ?? 'output.json'}
                onChange={(e) => updateConfig({ filename: e.target.value })}
              />
            </div>
            {(cfg.operation ?? 'write') === 'write' && (
              <div className="inspector__section">
                <label className="field-label">Content (supports {'{{field}}'})</label>
                <textarea
                  className="field-textarea code"
                  rows={4}
                  value={cfg.content ?? ''}
                  onFocus={trackFocus('content')}
                  onChange={(e) => updateConfig({ content: e.target.value })}
                />
              </div>
            )}
          </>
        );
      })()}

      {kind === 'action:webhook-response' && (() => {
        const cfg = config as WebhookResponseActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">HTTP Status Code</label>
              <input
                type="number"
                className="field-input"
                value={cfg.statusCode ?? 200}
                onChange={(e) => updateConfig({ statusCode: Number(e.target.value) })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Content-Type</label>
              <input
                className="field-input code"
                value={cfg.contentType ?? 'application/json'}
                onChange={(e) => updateConfig({ contentType: e.target.value })}
              />
            </div>
            <div className="inspector__section">
              <label className="field-label">Response Body (supports {'{{field}}'})</label>
              <textarea
                className="field-textarea code"
                rows={5}
                value={cfg.body ?? ''}
                onFocus={trackFocus('body')}
                onChange={(e) => updateConfig({ body: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'ui:sticky-note' && (() => {
        const cfg = config as StickyNoteConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Note Color</label>
              <select
                className="field-input"
                value={cfg.color ?? '#fef08a'}
                onChange={(e) => updateConfig({ color: e.target.value })}
              >
                <option value="#fef08a">Yellow</option>
                <option value="#bbf7d0">Green</option>
                <option value="#bfdbfe">Blue</option>
                <option value="#fbcfe8">Pink</option>
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Note Text</label>
              <textarea
                className="field-textarea"
                rows={5}
                value={cfg.text ?? ''}
                onChange={(e) => updateConfig({ text: e.target.value })}
              />
            </div>
          </>
        );
      })()}

      {kind === 'action:stop' && (() => {
        const cfg = config as StopActionConfig;
        return (
          <>
            <div className="inspector__section">
              <label className="field-label">Stop Status</label>
              <select
                className="field-input"
                value={cfg.status ?? 'success'}
                onChange={(e) =>
                  updateConfig({ status: e.target.value as StopActionConfig['status'] })
                }
              >
                <option value="success">Success (halt cleanly)</option>
                <option value="error">Error (fail workflow)</option>
              </select>
            </div>
            <div className="inspector__section">
              <label className="field-label">Reason / Message</label>
              <input
                className="field-input"
                value={cfg.reason ?? ''}
                onChange={(e) => updateConfig({ reason: e.target.value })}
                placeholder="Completed early"
              />
            </div>
          </>
        );
      })()}

      {kind === 'action:approval' && (() => {
        const cfg = config as ApprovalActionConfig;
        return (
          <div className="inspector__section">
            <label className="field-label">Approval Prompt (supports {'{{field}}'})</label>
            <textarea
              className="field-textarea"
              rows={3}
              value={cfg.message ?? ''}
              onFocus={trackFocus('message')}
              onChange={(e) => updateConfig({ message: e.target.value })}
              placeholder="Please approve sending email to {{email}}"
            />
          </div>
        );
      })()}

      {kind.startsWith('plugin:') && (() => {
        const pluginId = kind.slice('plugin:'.length);
        const pluginCfg = config as PluginNodeConfig;
        const matchingCreds = credentials.filter((c) => c.provider === pluginId);
        if (!plugin) {
          return (
            <div className="panel-empty">
              Plugin <code>{pluginId}</code> is not installed.
            </div>
          );
        }
        return (
          <>
            {matchingCreds.length > 0 && (
              <div className="inspector__section">
                <label className="field-label">Saved Credential</label>
                <select
                  className="field-input"
                  value={node.data.credentialId ?? ''}
                  onChange={(e) =>
                    onChange(node.id, label, config, {
                      credentialId: e.target.value || undefined,
                      retryCount: node.data.retryCount,
                    })
                  }
                >
                  <option value="">-- Enter key manually below --</option>
                  {matchingCreds.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {plugin.fields.map((field) => {
          const val = pluginCfg[field.key] ?? field.defaultValue ?? '';
          return (
            <div key={field.key} className="inspector__section">
              <label className="field-label">{field.label}</label>
              {field.type === 'textarea' ? (
                <textarea
                  className="field-textarea code"
                  rows={4}
                  value={String(val)}
                  placeholder={field.placeholder}
                  onFocus={trackFocus(field.key)}
                  onChange={(e) => updateConfig({ [field.key]: e.target.value })}
                />
              ) : field.type === 'select' ? (
                <select
                  className="field-input"
                  value={String(val)}
                  onChange={(e) => updateConfig({ [field.key]: e.target.value })}
                >
                  {Array.from(
                    new Set([
                      ...(field.options ?? []),
                      ...(field.key === 'model' ? installedOllamaModels : []),
                    ]),
                  ).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <input
                    type={
                      field.type === 'password'
                        ? 'password'
                        : field.type === 'number'
                          ? 'number'
                          : 'text'
                    }
                    className="field-input"
                    list={
                      field.key === 'model' && installedOllamaModels.length > 0
                        ? `ollama-models-${node.id}-${field.key}`
                        : undefined
                    }
                    value={String(val)}
                    placeholder={field.placeholder}
                    onFocus={trackFocus(field.key)}
                    onChange={(e) =>
                      updateConfig({
                        [field.key]:
                          field.type === 'number' ? Number(e.target.value) : e.target.value,
                      })
                    }
                  />
                  {field.key === 'model' && installedOllamaModels.length > 0 && (
                    <datalist id={`ollama-models-${node.id}-${field.key}`}>
                      {installedOllamaModels.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  )}
                </>
              )}
            </div>
          );
            })}
          </>
        );
      })()}

      {!kind.startsWith('trigger:') && (
        <div className="inspector__section">
          <label className="field-label">Retry on Fail</label>
          <select
            className="field-input"
            value={node.data.retryCount ?? 0}
            onChange={(e) =>
              onChange(node.id, label, config, {
                credentialId: node.data.credentialId,
                retryCount: Number(e.target.value),
              })
            }
          >
            <option value={0}>No retries</option>
            <option value={1}>Retry 1 time</option>
            <option value={2}>Retry 2 times</option>
            <option value={3}>Retry 3 times</option>
          </select>
        </div>
      )}

      {currentOutput !== undefined && (
        <div className="output-box">
          <div className="kv-footer" style={{ marginBottom: 4 }}>
            <span className="var-box__title" style={{ marginBottom: 0 }}>
              {node.data.pinnedOutput !== undefined ? 'Pinned Output' : 'Last Output'}
            </span>
            <button
              type="button"
              className="chip"
              onClick={() =>
                onChange(node.id, label, config, {
                  credentialId: node.data.credentialId,
                  retryCount: node.data.retryCount,
                  pinnedOutput:
                    node.data.pinnedOutput !== undefined ? undefined : currentOutput,
                })
              }
            >
              <Pin size={11} />
              {node.data.pinnedOutput !== undefined ? 'Unpin' : 'Pin Data'}
            </button>
          </div>
          <pre className="exec-json">{JSON.stringify(currentOutput, null, 2)}</pre>
        </div>
      )}

      <div className="inspector__footer">
        {onTestStep && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={testingStep}
            onClick={async () => {
              setTestingStep(true);
              try {
                await onTestStep(node.id);
              } finally {
                setTestingStep(false);
              }
            }}
          >
            <FlaskConical size={13} /> {testingStep ? 'Testing...' : 'Test Step'}
          </button>
        )}
        {onRunWorkflow && (
          <button type="button" className="btn btn--primary" onClick={onRunWorkflow}>
            <Play size={13} /> Run
          </button>
        )}
        <button
          type="button"
          className="btn btn--danger"
          onClick={() => onDelete(node.id)}
        >
          <Trash2 size={14} />
        </button>
      </div>
        </>
      )}
    </div>
  );
}
