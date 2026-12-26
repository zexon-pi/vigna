import type { Workflow } from '@automate/shared';
import type { Storage } from '../storage.js';
import type { CronScheduler } from '../scheduler.js';
import type { PluginRegistry } from '../plugins/registry.js';
import type { CredentialsStore } from '../credentials.js';
import type { EnvStore } from '../env.js';
import type { WorkspaceStore } from '../workspaces.js';
import type { ExecutionQueue } from '../queue.js';
import type { UserStore } from '../auth.js';
import type { ExecutionServices } from '../engine.js';
import type { AiUsageStore } from '../aiUsage.js';
import type { AuthTokenStore, MfaStore } from '../account.js';
import type { EmailSender } from '../email.js';

/** Everything the route modules need, assembled once in createApp(). */
export interface RouteDeps {
  storage: Storage;
  scheduler: CronScheduler;
  pluginRegistry: PluginRegistry;
  credentialsStore: CredentialsStore;
  envStore: EnvStore;
  workspaces: WorkspaceStore;
  queue: ExecutionQueue;
  userStore: UserStore;
  aiUsage: AiUsageStore;
  authTokens: AuthTokenStore;
  mfa: MfaStore;
  sendEmail: EmailSender;
  servicesFor: (ownerId?: string, workspaceId?: string) => ExecutionServices;
  canAccessWorkflow: (
    workflow: Workflow,
    reqUserId: string | undefined,
    requireWrite?: boolean
  ) => boolean;
}
