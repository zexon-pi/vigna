import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  applyMappings,
  getNodeInputSchema,
  getNodeOutputSchema,
  getNodeSampleData,
  suggestMappings,
  validateNodeMappings,
  type FieldMappingRule,
  type PluginDefinition,
  type SchemaField,
  type WorkflowNode,
} from '@automate/shared';

interface SmartMappingPanelProps {
  node: WorkflowNode;
  upstreamNodes: WorkflowNode[];
  plugins: PluginDefinition[];
  previousOutput?: unknown;
  onChangeMappings: (mappings: FieldMappingRule[]) => void;
}

function SchemaTreeNode({
  field,
  onPick,
  depth = 0,
}: {
  field: SchemaField;
  onPick: (f: SchemaField) => void;
  depth?: number;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  const hasChildren = Boolean(field.children && field.children.length > 0);

  return (
    <div style={{ paddingLeft: depth * 12 }}>
      <div className="schema-row">
        {hasChildren ? (
          <button
            type="button"
            className="schema-toggle"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className="schema-spacer" />
        )}
        <button
          type="button"
          className="schema-pick"
          onClick={() => onPick(field)}
          title={`Map "${field.path}"`}
        >
          <span className="schema-name">{field.name}</span>
          <span className={`schema-type schema-type--${field.type}`}>
            {field.type}
          </span>
          {field.sample !== undefined && (
            <span className="schema-sample">{String(field.sample).slice(0, 18)}</span>
          )}
        </button>
      </div>
      {hasChildren &&
        expanded &&
        field.children!.map((child) => (
          <SchemaTreeNode
            key={child.path}
            field={child}
            onPick={onPick}
            depth={depth + 1}
          />
        ))}
    </div>
  );
}

export function SmartMappingPanel({
  node,
  upstreamNodes,
  plugins,
  previousOutput,
  onChangeMappings,
}: SmartMappingPanelProps) {
  const mappings = node.data.mappings ?? [];

  const upstreamSchemas = useMemo(
    () =>
      upstreamNodes.map((un, idx) =>
        getNodeOutputSchema(un, idx === 0 ? previousOutput : undefined)
      ),
    [upstreamNodes, previousOutput]
  );

  const combinedSourceSchema = useMemo(
    () => upstreamSchemas.flat(),
    [upstreamSchemas]
  );

  const sampleSourceData = useMemo(() => {
    if (previousOutput !== undefined) return previousOutput;
    if (upstreamNodes[0]) return getNodeSampleData(upstreamNodes[0]);
    return {};
  }, [upstreamNodes, previousOutput]);

  const targetSchema = useMemo(
    () => getNodeInputSchema(node, plugins),
    [node, plugins]
  );

  const suggestions = useMemo(
    () => suggestMappings(combinedSourceSchema, targetSchema, mappings),
    [combinedSourceSchema, targetSchema, mappings]
  );

  const validationErrors = useMemo(
    () => validateNodeMappings(node, upstreamSchemas, plugins),
    [node, upstreamSchemas, plugins]
  );

  const previewOutput = useMemo(
    () => applyMappings(sampleSourceData, mappings),
    [sampleSourceData, mappings]
  );

  const addMapping = (sourcePath: string, targetField: string, sourceType?: SchemaField['type']) => {
    const rule: FieldMappingRule = {
      id: `map-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sourcePath,
      targetField,
      sourceType,
    };
    onChangeMappings([...mappings, rule]);
  };

  const moveMapping = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= mappings.length) return;
    const copy = [...mappings];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    onChangeMappings(copy);
  };

  return (
    <div className="smart-map">
      <div className="smart-map__section">
        <div className="smart-map__heading">
          Source Fields {previousOutput === undefined ? '(Inferred Sample)' : '(Live Run)'}
        </div>
        {combinedSourceSchema.length === 0 ? (
          <div className="panel-empty">
            Connect an upstream node (or run the previous step) to browse its output fields.
          </div>
        ) : (
          <div className="schema-tree">
            {combinedSourceSchema.map((f) => (
              <SchemaTreeNode
                key={f.path}
                field={f}
                onPick={(picked) => addMapping(picked.path, picked.name, picked.type)}
              />
            ))}
          </div>
        )}
      </div>

      {suggestions.length > 0 && (
        <div className="var-box">
          <div className="var-box__title">
            <Sparkles size={12} />
            <span>Suggested Mappings</span>
          </div>
          <div className="suggestion-list">
            {suggestions.map((s) => (
              <button
                key={`${s.sourcePath}->${s.targetField}`}
                type="button"
                className="suggestion-chip"
                onClick={() => addMapping(s.sourcePath, s.targetField, s.sourceType)}
                title={s.reason}
              >
                <code>{s.sourcePath}</code>
                <ArrowRight size={11} />
                <strong>{s.targetField}</strong>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="smart-map__section">
        <div className="kv-footer" style={{ marginBottom: 6 }}>
          <span className="smart-map__heading" style={{ marginBottom: 0 }}>
            Field Mappings ({mappings.length})
          </span>
          <button
            type="button"
            className="chip"
            onClick={() => addMapping('', targetSchema[0]?.name || 'field')}
          >
            <Plus size={11} /> Add
          </button>
        </div>

        {mappings.length === 0 ? (
          <div className="var-box__empty">
            Click a source field above or apply a suggestion to map it.
          </div>
        ) : (
          <div className="mapping-list">
            {mappings.map((m, idx) => (
              <div key={m.id} className="mapping-row">
                <input
                  className="field-input code"
                  placeholder="source.path"
                  value={m.sourcePath}
                  onChange={(e) => {
                    const next = [...mappings];
                    next[idx] = { ...m, sourcePath: e.target.value };
                    onChangeMappings(next);
                  }}
                />
                <ArrowRight size={12} className="mapping-arrow" />
                <input
                  className="field-input code"
                  placeholder="targetField"
                  list={`targets-${node.id}`}
                  value={m.targetField}
                  onChange={(e) => {
                    const next = [...mappings];
                    next[idx] = { ...m, targetField: e.target.value };
                    onChangeMappings(next);
                  }}
                />
                <button
                  type="button"
                  className="btn btn--ghost kv-del"
                  onClick={() => moveMapping(idx, -1)}
                  disabled={idx === 0}
                  title="Move up"
                >
                  <ArrowUp size={11} />
                </button>
                <button
                  type="button"
                  className="btn btn--ghost kv-del"
                  onClick={() => moveMapping(idx, 1)}
                  disabled={idx === mappings.length - 1}
                  title="Move down"
                >
                  <ArrowDown size={11} />
                </button>
                <button
                  type="button"
                  className="btn btn--ghost kv-del"
                  onClick={() => onChangeMappings(mappings.filter((x) => x.id !== m.id))}
                  title="Remove"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
            <datalist id={`targets-${node.id}`}>
              {targetSchema.map((t) => (
                <option key={t.path} value={t.name} />
              ))}
            </datalist>
          </div>
        )}
      </div>

      {validationErrors.length > 0 && (
        <div className="mapping-errors">
          {validationErrors.map((err, i) => (
            <div key={i} className="mapping-error-item">
              <AlertTriangle size={12} />
              <span>{err.message}</span>
            </div>
          ))}
        </div>
      )}

      {mappings.length > 0 && (
        <div className="output-box">
          <div className="var-box__title" style={{ marginBottom: 4 }}>
            Mapping Preview ({previousOutput === undefined ? 'Sample Data' : 'Last Run Data'})
          </div>
          <pre className="exec-json">{JSON.stringify(previewOutput, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}
