import type { Credential, PluginDefinition, Workflow, WorkflowNode } from '@automate/shared';
import type { CredentialsStore } from './credentials.js';
import type { PluginRegistry } from './plugins/registry.js';
import type { Storage } from './storage.js';

/** Config keys that hold credentials rather than ordinary settings. */
const SECRET_KEY =
  /^(api[_-]?key|token|access[_-]?token|auth[_-]?token|bot[_-]?token|secret|client[_-]?secret|password|webhook[_-]?url|signing[_-]?secret)$/i;

// `secretEnv` names an environment variable; it is not a secret itself.
const NEVER_EXTRACT = new Set(['secretEnv']);

export function isSecretFieldKey(key: string): boolean {
  return !NEVER_EXTRACT.has(key) && SECRET_KEY.test(key);
}

/**
 * Moves inline secrets out of workflow JSON into the owner's encrypted
 * credential vault, leaving a `credentialId` reference behind. Existing
 * credentials are updated in place; foreign ones are never reused.
 */
export async function extractInlineSecrets(
  workflow: Workflow,
  credentialsStore: CredentialsStore,
  pluginRegistry: PluginRegistry,
  ownerId?: string
): Promise<{ workflow: Workflow; extracted: number }> {
  let extracted = 0;
  const nodes: WorkflowNode[] = [];

  for (const node of workflow.nodes) {
    const config = { ...((node.data.config ?? {}) as Record<string, unknown>) };
    const keys = new Set<string>();

    // An auth header can't be split field-by-field; vault the whole blob.
    if (
      typeof config.headersJson === 'string' &&
      /authorization|cookie|api[-_]?key|token|secret/i.test(config.headersJson)
    ) {
      keys.add('headersJson');
    }

    for (const [key, value] of Object.entries(config)) {
      if (typeof value === 'string' && value.trim() && isSecretFieldKey(key)) keys.add(key);
    }

    if (node.data.kind.startsWith('plugin:')) {
      const plugin: PluginDefinition | undefined = await pluginRegistry.getPlugin(
        node.data.kind.slice('plugin:'.length),
        ownerId
      );
      for (const field of plugin?.fields ?? []) {
        const value = config[field.key];
        if (field.type === 'password' && typeof value === 'string' && value.trim()) {
          keys.add(field.key);
        }
      }
    }

    if (keys.size === 0) {
      nodes.push(node);
      continue;
    }

    const data: Record<string, string> = {};
    for (const key of keys) {
      data[key] = String(config[key]);
      delete config[key];
      extracted += 1;
    }

    let credentialId = node.data.credentialId;
    if (credentialId) {
      const existing = await credentialsStore.get(credentialId);
      // Only reuse if the credential is instance-wide in an instance-wide context,
      // or if it belongs to the same owner.
      if (
        existing &&
        ((!existing.userId && !ownerId) || existing.userId === ownerId)
      ) {
        await credentialsStore.save({ ...existing, data: { ...existing.data, ...data } });
      } else {
        credentialId = undefined;
      }
    }
    if (!credentialId) {
      const saved: Credential = await credentialsStore.save({
        name: `${workflow.name} · ${node.data.label}`,
        provider: node.data.kind.startsWith('plugin:')
          ? node.data.kind.slice('plugin:'.length)
          : 'workflow-secret',
        data,
        userId: ownerId,
      });
      credentialId = saved.id;
    }

    nodes.push({
      ...node,
      data: {
        ...node.data,
        config: config as unknown as WorkflowNode['data']['config'],
        credentialId,
      },
    });
  }

  return { workflow: extracted > 0 ? { ...workflow, nodes } : workflow, extracted };
}

function redactHeaders(raw: unknown): unknown {
  if (typeof raw !== 'string' || !raw.trim()) return raw;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const key of Object.keys(parsed)) {
      if (/authorization|cookie|api[-_]?key|token|secret/i.test(key)) {
        parsed[key] = '••••••••';
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return raw;
  }
}

/** Remove anything secret-shaped before a workflow leaves its owner's account. */
export function redactWorkflowForSharing(workflow: Workflow): Workflow {
  return {
    ...workflow,
    nodes: workflow.nodes.map((node) => {
      const config = { ...((node.data.config ?? {}) as Record<string, unknown>) };
      for (const key of Object.keys(config)) {
        if (isSecretFieldKey(key)) delete config[key];
      }
      if (config.headersJson !== undefined) {
        config.headersJson = redactHeaders(config.headersJson);
      }
      const { credentialId: _credentialId, ...rest } = node.data;
      return {
        ...node,
        data: { ...rest, config: config as unknown as WorkflowNode['data']['config'] },
      };
    }),
  };
}

/**
 * One-time (idempotent) sweep for data saved before save-time extraction:
 * rewrites stored workflows and their version snapshots so no inline secret
 * survives, without changing any node's behaviour at run time.
 */
export async function scrubStoredSecrets(
  storage: Storage,
  credentialsStore: CredentialsStore,
  pluginRegistry: PluginRegistry
): Promise<{ workflows: number; versions: number }> {
  let workflows = 0;
  let versions = 0;
  for (const wf of await storage.listWorkflows()) {
    const { workflow: clean, extracted } = await extractInlineSecrets(
      wf,
      credentialsStore,
      pluginRegistry,
      wf.userId
    );
    if (extracted > 0) {
      await storage.saveWorkflow(clean);
      workflows += 1;
    }
    for (const version of storage.listWorkflowVersions(wf.id)) {
      const snapshot: Workflow = {
        ...wf,
        name: `${wf.name} (v${version.version})`,
        nodes: version.nodes,
        edges: version.edges,
      };
      const result = await extractInlineSecrets(
        snapshot,
        credentialsStore,
        pluginRegistry,
        wf.userId
      );
      if (result.extracted > 0) {
        storage.updateWorkflowVersionNodes(version.id, result.workflow.nodes);
        versions += 1;
      }
    }
  }
  return { workflows, versions };
}

/** A clone must never inherit the source owner's credential references. */
export function stripCredentials(workflow: Workflow): Workflow {
  return {
    ...workflow,
    nodes: workflow.nodes.map((node) => {
      const { credentialId: _credentialId, ...data } = node.data;
      return { ...node, data: data as WorkflowNode['data'] };
    }),
  };
}
