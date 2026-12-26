import cron from 'node-cron';
import {
  getNodeOutputSchema,
  validateNodeMappings,
  type CodeActionConfig,
  type ConditionActionConfig,
  type CronTriggerConfig,
  type HttpActionConfig,
  type ManualTriggerConfig,
  type PluginDefinition,
  type SubWorkflowActionConfig,
  type VignaAiActionConfig,
  type WebhookTriggerConfig,
  type Workflow,
  type WorkflowEdge,
  type WorkflowNode,
} from '@automate/shared';

export function validateNodeConfig(node: WorkflowNode): string[] {
  const errors: string[] = [];
  const { kind, config } = node.data;
  const cfg = config ?? ({} as never);

  switch (kind) {
    case 'trigger:manual': {
      const m = cfg as ManualTriggerConfig;
      if (m.payloadJson?.trim()) {
        try {
          JSON.parse(m.payloadJson);
        } catch {
          errors.push('Manual Trigger payloadJson must be valid JSON');
        }
      }
      break;
    }
    case 'trigger:webhook': {
      const w = cfg as WebhookTriggerConfig;
      if (!w.slug?.trim()) errors.push('Webhook slug is required');
      break;
    }
    case 'trigger:cron': {
      const c = cfg as CronTriggerConfig;
      if (!c.expression?.trim() || !cron.validate(c.expression)) {
        errors.push(`Invalid cron expression "${c.expression ?? ''}"`);
      }
      break;
    }
    case 'action:http': {
      const h = cfg as HttpActionConfig;
      if (!h.url?.trim()) errors.push('HTTP Request URL is required');
      if (h.headersJson?.trim() && !h.headersJson.includes('{{')) {
        try {
          JSON.parse(h.headersJson);
        } catch {
          errors.push('HTTP headersJson must be valid JSON');
        }
      }
      break;
    }
    case 'action:code': {
      const codeCfg = cfg as CodeActionConfig;
      if (!codeCfg.code?.trim()) errors.push('JS Code body cannot be empty');
      break;
    }
    case 'action:condition': {
      const condCfg = cfg as ConditionActionConfig;
      if (!condCfg.field?.trim()) errors.push('Condition field is required');
      break;
    }
    case 'action:vigna-ai': {
      const aiCfg = cfg as VignaAiActionConfig;
      if (!aiCfg.inputField?.trim()) errors.push('VIGNA AI input field is required');
      if (!aiCfg.outputField?.trim()) errors.push('VIGNA AI output field is required');
      break;
    }
    case 'action:subworkflow': {
      const subCfg = cfg as SubWorkflowActionConfig;
      if (!subCfg.workflowId?.trim()) errors.push('Target Sub-Workflow is required');
      break;
    }
    default:
      break;
  }

  return errors;
}

/** Detect cycles in the workflow graph using DFS. Returns the cycle path if found. */
function findCycle(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): string[] | null {
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    const targets = adj.get(e.source);
    if (targets && e.target) targets.push(e.target);
  }

  const visited = new Set<string>();
  const recStack = new Set<string>();
  const path: string[] = [];

  function dfs(nodeId: string): string[] | null {
    visited.add(nodeId);
    recStack.add(nodeId);
    path.push(nodeId);

    for (const neighbor of adj.get(nodeId) ?? []) {
      if (!visited.has(neighbor)) {
        const result = dfs(neighbor);
        if (result) return result;
      } else if (recStack.has(neighbor)) {
        // Found a cycle: return the cycle portion of the path
        const cycleStart = path.indexOf(neighbor);
        return path.slice(cycleStart);
      }
    }

    path.pop();
    recStack.delete(nodeId);
    return null;
  }

  for (const n of nodes) {
    if (!visited.has(n.id)) {
      const result = dfs(n.id);
      if (result) return result;
    }
  }
  return null;
}

/** Find nodes unreachable from any trigger node. */
function findUnreachableNodes(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): string[] {
  const triggerIds = new Set(
    nodes.filter((n) => n.data.kind.startsWith('trigger:')).map((n) => n.id)
  );

  if (triggerIds.size === 0) return [];

  // Build reverse adjacency: target -> sources
  const reverseAdj = new Map<string, string[]>();
  for (const n of nodes) reverseAdj.set(n.id, []);
  for (const e of edges) {
    const sources = reverseAdj.get(e.target);
    if (sources && e.source) sources.push(e.source);
  }

  // BFS backward from all triggers to find all reachable nodes
  const reachable = new Set<string>();
  const queue = [...triggerIds];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (reachable.has(current)) continue;
    reachable.add(current);
    for (const source of reverseAdj.get(current) ?? []) {
      if (!reachable.has(source)) queue.push(source);
    }
  }

  return nodes
    .filter((n) => !reachable.has(n.id))
    .map((n) => n.id);
}

export function validateWorkflow(
  workflow: Workflow,
  plugins: PluginDefinition[] = []
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const nodeMap = new Map(workflow.nodes.map((n) => [n.id, n]));

  for (const node of workflow.nodes) {
    for (const err of validateNodeConfig(node)) {
      errors.push(`${node.data.label}: ${err}`);
    }
    if (node.data.mappings && node.data.mappings.length > 0) {
      const upstreamNodes = workflow.edges
        .filter((e) => e.target === node.id)
        .map((e) => nodeMap.get(e.source))
        .filter((n): n is WorkflowNode => Boolean(n));
      const upstreamSchemas = upstreamNodes.map((un) => getNodeOutputSchema(un));
      for (const mErr of validateNodeMappings(node, upstreamSchemas, plugins)) {
        errors.push(`${mErr.nodeLabel} (${mErr.field}): ${mErr.message}`);
      }
    }
  }

  // Cycle detection
  const cycle = findCycle(workflow.nodes, workflow.edges);
  if (cycle) {
    errors.push(
      `Workflow contains a cycle: ${cycle.join(' → ')} → ${cycle[0]}. Cycles cause infinite execution.`
    );
  }

  // Unreachable node detection
  const unreachable = findUnreachableNodes(workflow.nodes, workflow.edges);
  for (const nodeId of unreachable) {
    const node = nodeMap.get(nodeId);
    if (node) {
      errors.push(
        `Node "${node.data.label}" (${nodeId}) is unreachable from any trigger and will never execute.`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}
