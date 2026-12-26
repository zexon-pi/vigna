import { describe, expect, it } from 'vitest';
import type { Workflow } from '@automate/shared';
import { cancelWorkflowExecution, executeWorkflow } from '../src/engine.js';

describe('workflow lifecycle', () => {
  it('does not leave a missing-trigger run marked active', async () => {
    const workflow: Workflow = {
      id: 'missing-trigger-test',
      name: 'Missing trigger',
      active: false,
      nodes: [],
      edges: [],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const result = await executeWorkflow(workflow, 'trigger:manual');
    expect(result.status).toBe('error');
    expect(cancelWorkflowExecution(workflow.id)).toBe(false);
  });
});
