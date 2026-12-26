import { describe, expect, it } from 'vitest';
import { AI_MODEL_PROVIDERS, AI_SHOWCASE_MODELS } from '../src/aiModelCatalog';
import { isAiModelPlugin } from '../src/pluginGroups';
import { WORKFLOW_TEMPLATES } from '../src/templates';
import { THEME_VARIANTS } from '../src/theme';

describe('VIGNA catalog and UI helpers', () => {
  it('provides 34 unique global AI model providers with valid https logos', () => {
    expect(AI_MODEL_PROVIDERS.length).toBe(34);
    const ids = new Set(AI_MODEL_PROVIDERS.map((p) => p.id));
    expect(ids.size).toBe(34);
    for (const p of AI_MODEL_PROVIDERS) {
      expect(p.domain.length).toBeGreaterThan(2);
      expect(p.keyUrl.startsWith('https://')).toBe(true);
      expect(p.name.length).toBeGreaterThan(0);
    }
    expect(AI_SHOWCASE_MODELS.length).toBeGreaterThan(10);
  });

  it('filters AI model provider nodes out of Plugins while keeping simple-memory', () => {
    expect(isAiModelPlugin({ id: 'openai', category: 'AI' })).toBe(true);
    expect(isAiModelPlugin({ id: 'anthropic', category: 'AI' })).toBe(true);
    expect(isAiModelPlugin({ id: 'gemini', category: 'AI' })).toBe(true);
    expect(isAiModelPlugin({ id: 'simple-memory', category: 'AI' })).toBe(false);
    expect(isAiModelPlugin({ id: 'slack', category: 'Communication' })).toBe(false);
  });

  it('ships valid workflow templates with nodes and edges', () => {
    expect(WORKFLOW_TEMPLATES.length).toBeGreaterThan(0);
    for (const tpl of WORKFLOW_TEMPLATES) {
      expect(tpl.name.trim().length).toBeGreaterThan(0);
      expect(tpl.nodes.length).toBeGreaterThan(0);
      const nodeIds = new Set(tpl.nodes.map((n) => n.id));
      for (const edge of tpl.edges) {
        expect(nodeIds.has(edge.source)).toBe(true);
        expect(nodeIds.has(edge.target)).toBe(true);
      }
    }
  });

  it('defines theme variants with unique ids', () => {
    expect(THEME_VARIANTS.length).toBeGreaterThan(0);
    const ids = new Set(THEME_VARIANTS.map((t) => t.id));
    expect(ids.size).toBe(THEME_VARIANTS.length);
  });
});
