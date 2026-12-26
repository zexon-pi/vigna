import type { PluginDefinition } from '@automate/shared';

const AI_MODEL_PROVIDER_NODES = new Set(['openai', 'anthropic', 'gemini']);

/** Keep provider model steps out of Plugins; AI utilities such as memory stay there. */
export function isAiModelPlugin(plugin: Pick<PluginDefinition, 'id' | 'category'>): boolean {
  return plugin.id !== 'simple-memory' && AI_MODEL_PROVIDER_NODES.has(plugin.id);
}
