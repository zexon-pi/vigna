import type { Workflow } from '@automate/shared';
import type { WorkspaceStore } from '../workspaces.js';

function allowOwnerless(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.ALLOW_OWNERLESS_RESOURCES === 'true';
}

/** Owner-scoped resource check. Ownerless rows are rejected in production unless opted in. */
export function canAccessResource(
  resourceUserId: string | undefined,
  reqUserId: string | undefined
): boolean {
  if (!resourceUserId) return allowOwnerless();
  return resourceUserId === reqUserId;
}

/**
 * Workflow visibility: the owner, any member of the owning workspace (write
 * access requires owner/editor), or ownerless workflows in dev/opted-in instances.
 */
export function createWorkflowAccess(workspaces: WorkspaceStore) {
  return (
    workflow: Workflow,
    reqUserId: string | undefined,
    requireWrite = false
  ): boolean => {
    if (!workflow.userId && !workflow.workspaceId) return allowOwnerless();
    if (workflow.userId && workflow.userId === reqUserId) return true;
    if (workflow.workspaceId && reqUserId) {
      const role = workspaces.getMemberRole(workflow.workspaceId, reqUserId);
      if (!role) return false;
      return requireWrite ? role === 'owner' || role === 'editor' : true;
    }
    return false;
  };
}
