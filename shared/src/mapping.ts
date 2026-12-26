import type {
  DatabaseTriggerConfig,
  FieldMappingRule,
  FileTriggerConfig,
  ManualTriggerConfig,
  PluginDefinition,
  SchemaField,
  SchemaFieldType,
  WorkflowNode,
} from './types.js';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function detectType(val: unknown): SchemaFieldType {
  if (val === null) return 'null';
  if (val === undefined) return 'unknown';
  if (Array.isArray(val)) return 'array';
  const t = typeof val;
  if (t === 'string' || t === 'number' || t === 'boolean' || t === 'object') {
    return t;
  }
  return 'unknown';
}

export function inferSchemaFromValue(
  val: unknown,
  prefix = '',
  depth = 0
): SchemaField[] {
  if (depth > 4 || val === null || val === undefined) return [];
  if (Array.isArray(val)) {
    const first = val[0];
    if (first !== undefined && typeof first === 'object' && first !== null) {
      return inferSchemaFromValue(first, prefix ? `${prefix}[0]` : '[0]', depth + 1);
    }
    return [];
  }
  if (typeof val !== 'object') return [];

  const fields: SchemaField[] = [];
  for (const [key, child] of Object.entries(val as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(key)) continue;
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const type = detectType(child);
    const field: SchemaField = {
      path: fullPath,
      name: key,
      type,
      sample: type === 'object' || type === 'array' ? undefined : child,
    };
    if (type === 'object') {
      field.children = inferSchemaFromValue(child, fullPath, depth + 1);
    } else if (type === 'array' && Array.isArray(child) && child.length > 0) {
      field.children = inferSchemaFromValue(child[0], `${fullPath}[0]`, depth + 1);
    }
    fields.push(field);
  }
  return fields;
}

export function flattenSchemaFields(fields: SchemaField[]): SchemaField[] {
  const out: SchemaField[] = [];
  for (const f of fields) {
    out.push(f);
    if (f.children && f.children.length > 0) {
      out.push(...flattenSchemaFields(f.children));
    }
  }
  return out;
}

export function getNodeSampleData(
  node: WorkflowNode,
  lastExecutionOutput?: unknown
): unknown {
  if (lastExecutionOutput !== undefined) return lastExecutionOutput;
  if (node.data.pinnedOutput !== undefined) return node.data.pinnedOutput;

  const { kind, config } = node.data;
  switch (kind) {
    case 'trigger:manual': {
      const cfg = (config ?? {}) as ManualTriggerConfig;
      if (cfg.payloadJson?.trim()) {
        try {
          return JSON.parse(cfg.payloadJson);
        } catch {
          return { triggeredAt: '2026-01-01T00:00:00.000Z' };
        }
      }
      return { triggeredAt: '2026-01-01T00:00:00.000Z' };
    }
    case 'trigger:webhook':
      return {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        query: {},
        body: { message: 'sample', email: 'user@example.com' },
        receivedAt: '2026-01-01T00:00:00.000Z',
      };
    case 'trigger:cron':
      return { scheduledAt: '2026-01-01T09:00:00.000Z' };
    case 'trigger:chat':
      return { message: 'Hello assistant' };
    case 'trigger:file':
      return { filename: 'data.json', data: {} };
    case 'trigger:database':
      return { rows: [], count: 0 };
    case 'action:http':
      return { status: 200, ok: true, data: {} };
    case 'action:loop':
      return { items: [], count: 0, results: [] };
    case 'action:filter':
      return { items: [], count: 0 };
    case 'action:merge':
      return { merged: [] };
    case 'action:file':
      return { filename: 'output.json', data: {} };
    case 'action:stop':
      return { stopped: true, reason: 'Completed' };
    case 'action:approval':
      return { approved: true, approvalComment: '', approvedAt: '2026-01-01T00:00:00.000Z' };
    default:
      if (
        kind === 'plugin:gemini' ||
        kind === 'plugin:anthropic' ||
        kind === 'plugin:openai' ||
        kind === 'plugin:ollama' ||
        kind === 'plugin:ai-agent'
      ) {
        return { model: 'default', reply: 'Sample AI response', raw: {} };
      }
      if (kind.startsWith('plugin:')) {
        return { status: 200, ok: true, data: {} };
      }
      return {};
  }
}

export function getNodeOutputSchema(
  node: WorkflowNode,
  lastExecutionOutput?: unknown
): SchemaField[] {
  const sample = getNodeSampleData(node, lastExecutionOutput);
  return inferSchemaFromValue(sample);
}

export function getNodeInputSchema(
  node: WorkflowNode,
  plugins: PluginDefinition[] = []
): SchemaField[] {
  const { kind } = node.data;

  if (kind.startsWith('plugin:')) {
    const pluginId = kind.slice('plugin:'.length);
    const plugin = plugins.find((p) => p.id === pluginId);
    if (!plugin) return [];
    return plugin.fields.map((f) => ({
      path: f.key,
      name: f.key,
      type: f.type === 'number' ? 'number' : 'string',
      required: Boolean(f.required),
    }));
  }

  switch (kind) {
    case 'action:http':
      return [
        { path: 'url', name: 'url', type: 'string', required: true },
        { path: 'body', name: 'body', type: 'unknown', required: false },
      ];
    case 'action:condition':
      return [
        { path: 'field', name: 'field', type: 'unknown', required: true },
        { path: 'value', name: 'value', type: 'string', required: false },
      ];
    case 'action:filter':
      return [
        { path: 'items', name: 'items', type: 'array', required: true },
      ];
    case 'action:loop':
      return [
        { path: 'items', name: 'items', type: 'array', required: true },
      ];
    case 'action:webhook-response':
      return [
        { path: 'body', name: 'body', type: 'unknown', required: false },
        { path: 'statusCode', name: 'statusCode', type: 'number', required: false },
      ];
    case 'action:file':
      return [
        { path: 'filename', name: 'filename', type: 'string', required: true },
        { path: 'content', name: 'content', type: 'string', required: false },
      ];
    default:
      return [];
  }
}

function parsePathSegments(rawPath: string): string[] {
  const normalized = rawPath.trim().replace(/\[(\d+)\]/g, '.$1');
  if (!normalized) return [];
  return normalized.split('.').filter(Boolean);
}

export function resolveSafePath(
  source: unknown,
  path: string
): { found: boolean; value: unknown } {
  if (!path.trim()) return { found: false, value: undefined };
  const segments = parsePathSegments(path);
  if (segments.length === 0) return { found: false, value: undefined };

  let current: unknown = source;
  for (const seg of segments) {
    if (UNSAFE_KEYS.has(seg)) {
      return { found: false, value: undefined };
    }
    if (current === null || current === undefined) {
      return { found: false, value: undefined };
    }
    if (Array.isArray(current)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[idx];
    } else if (typeof current === 'object') {
      const record = current as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, seg)) {
        return { found: false, value: undefined };
      }
      current = record[seg];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: current };
}

export function applyMappings(
  source: unknown,
  mappings: FieldMappingRule[]
): Record<string, unknown> {
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const rule of mappings) {
    const target = rule.targetField.trim();
    if (!target || UNSAFE_KEYS.has(target)) continue;
    const { found, value } = resolveSafePath(source, rule.sourcePath);
    if (found) {
      // Preserve falsy values (0, false, "", null) explicitly
      out[target] = value;
    }
  }
  return { ...out };
}

const SYNONYM_GROUPS: string[][] = [
  ['username', 'user_name', 'login', 'handle'],
  ['email', 'email_address', 'customer_email', 'mail', 'to'],
  ['amount', 'total', 'total_price', 'price', 'order_total', 'cost'],
  ['name', 'full_name', 'customer_name', 'title'],
  ['message', 'text', 'content', 'body', 'prompt', 'reply'],
  ['id', 'user_id', 'order_id', 'record_id'],
  ['phone', 'phone_number', 'mobile', 'to'],
  ['items', 'records', 'rows', 'list', 'data'],
];

function normalizeFieldName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function areSynonyms(a: string, b: string): boolean {
  const na = normalizeFieldName(a);
  const nb = normalizeFieldName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  for (const group of SYNONYM_GROUPS) {
    const normGroup = group.map(normalizeFieldName);
    if (normGroup.includes(na) && normGroup.includes(nb)) return true;
  }
  return false;
}

export function isTypeCompatible(
  sourceType: SchemaFieldType,
  targetType: SchemaFieldType
): boolean {
  if (sourceType === 'unknown' || targetType === 'unknown') return true;
  if (sourceType === targetType) return true;
  return false;
}

export interface MappingSuggestion {
  sourcePath: string;
  targetField: string;
  sourceType: SchemaFieldType;
  reason: string;
  confidence: 'high' | 'medium';
}

export function suggestMappings(
  sourceSchema: SchemaField[],
  targetSchema: SchemaField[],
  existingMappings: FieldMappingRule[] = []
): MappingSuggestion[] {
  const flatSources = flattenSchemaFields(sourceSchema).filter(
    (s) => s.type !== 'object'
  );
  const usedTargets = new Set(existingMappings.map((m) => m.targetField));
  const suggestions: MappingSuggestion[] = [];

  for (const target of targetSchema) {
    if (usedTargets.has(target.name)) continue;

    let bestMatch: { field: SchemaField; confidence: 'high' | 'medium'; reason: string } | null =
      null;

    for (const src of flatSources) {
      if (!isTypeCompatible(src.type, target.type)) continue;
      const normSrc = normalizeFieldName(src.name);
      const normTgt = normalizeFieldName(target.name);

      if (normSrc === normTgt) {
        bestMatch = {
          field: src,
          confidence: 'high',
          reason: `Exact name match "${src.name}"`,
        };
        break;
      }
      if (areSynonyms(src.name, target.name)) {
        bestMatch = {
          field: src,
          confidence: 'high',
          reason: `Semantic match "${src.name}" → "${target.name}"`,
        };
      } else if (
        !bestMatch &&
        normSrc.length >= 3 &&
        normTgt.length >= 3 &&
        (normSrc.includes(normTgt) || normTgt.includes(normSrc))
      ) {
        bestMatch = {
          field: src,
          confidence: 'medium',
          reason: `Similar name "${src.name}"`,
        };
      }
    }

    if (bestMatch) {
      suggestions.push({
        sourcePath: bestMatch.field.path,
        targetField: target.name,
        sourceType: bestMatch.field.type,
        reason: bestMatch.reason,
        confidence: bestMatch.confidence,
      });
    }
  }

  return suggestions;
}

export interface MappingValidationError {
  nodeId: string;
  nodeLabel: string;
  field: string;
  message: string;
}

export function validateNodeMappings(
  node: WorkflowNode,
  upstreamSchemas: SchemaField[][],
  plugins: PluginDefinition[] = []
): MappingValidationError[] {
  const errors: MappingValidationError[] = [];
  const mappings = node.data.mappings ?? [];
  if (mappings.length === 0) return errors;

  const targetSchema = getNodeInputSchema(node, plugins);
  const targetMap = new Map(targetSchema.map((f) => [f.path, f]));
  const flatSources = upstreamSchemas.flatMap((s) => flattenSchemaFields(s));
  const sourceMap = new Map(flatSources.map((s) => [s.path, s]));

  if (upstreamSchemas.length === 0) {
    errors.push({
      nodeId: node.id,
      nodeLabel: node.data.label,
      field: '*',
      message: `Node "${node.data.label}" has field mappings but no connected upstream node.`,
    });
    return errors;
  }

  for (const rule of mappings) {
    if (!rule.targetField.trim()) {
      errors.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        field: rule.sourcePath,
        message: 'Destination field name cannot be empty.',
      });
      continue;
    }

    if (rule.sourcePath.includes('[]') || rule.sourcePath.includes('*')) {
      errors.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        field: rule.targetField,
        message: `Unsupported array wildcard in source path "${rule.sourcePath}". Use an index like [0] or a Loop node.`,
      });
      continue;
    }

    const segments = parsePathSegments(rule.sourcePath);
    if (segments.some((s) => UNSAFE_KEYS.has(s))) {
      errors.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        field: rule.targetField,
        message: `Invalid source path "${rule.sourcePath}".`,
      });
      continue;
    }

    const srcField = sourceMap.get(rule.sourcePath);
    if (flatSources.length > 0 && !srcField) {
      errors.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        field: rule.targetField,
        message: `Source path "${rule.sourcePath}" was not found in upstream output.`,
      });
      continue;
    }

    const tgtField = targetMap.get(rule.targetField);
    const srcType = srcField?.type ?? rule.sourceType ?? 'unknown';
    if (tgtField && !isTypeCompatible(srcType, tgtField.type)) {
      errors.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        field: rule.targetField,
        message: `Source field "${rule.sourcePath}" is a ${srcType}, but destination expects a ${tgtField.type}.`,
      });
    }
  }

  // Check required destination fields when mappings are configured
  const mappedTargets = new Set(mappings.map((m) => m.targetField));
  const cfg = (node.data.config ?? {}) as Record<string, unknown>;
  for (const reqField of targetSchema) {
    if (!reqField.required) continue;
    const hasConfigVal = cfg[reqField.name] !== undefined && String(cfg[reqField.name]).trim() !== '';
    if (!mappedTargets.has(reqField.name) && !hasConfigVal) {
      errors.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        field: reqField.name,
        message: `Required field "${reqField.name}" has no mapping.`,
      });
    }
  }

  return errors;
}
