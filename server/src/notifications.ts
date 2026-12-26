import type { Execution, Workflow } from '@automate/shared';
import type { Storage } from './storage.js';
import type { UserStore } from './auth.js';
import type { EmailSender } from './email.js';
import { safeFetch } from './urlGuard.js';

export type SlackSender = (webhookUrl: string, text: string) => Promise<void>;

export const defaultSlackSender: SlackSender = async (webhookUrl, text) => {
  const res = await safeFetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error(`Slack webhook returned ${res.status}`);
};

/**
 * Sends failure alerts only for workflows that opted in. Channels are
 * configured server-side (FAILURE_NOTIFY_EMAIL, FAILURE_SLACK_WEBHOOK_URL),
 * so workflow JSON never carries a secret webhook URL.
 */
export class FailureNotifier {
  constructor(
    private deps: {
      storage: Storage;
      userStore: UserStore;
      sendEmail: EmailSender;
      sendSlack?: SlackSender;
    }
  ) {}

  async executionFailed(execution: Execution): Promise<void> {
    if (execution.status !== 'error') return;
    const workflow = await this.deps.storage.getWorkflow(execution.workflowId);
    if (!workflow?.notifyOnFailure) return;
    const detail = execution.error || 'The execution ended with an error.';
    this.deps.storage.markWorkflowFailing(workflow.id, detail);
    await this.deliver(
      workflow,
      `Workflow failed: ${workflow.name}\nExecution: ${execution.id}\nTrigger: ${execution.triggerType}\nError: ${detail}`,
      `[VIGNA] ${workflow.name} failed`
    );
  }

  async deadLetter(workflowId: string, error: string): Promise<void> {
    const workflow = await this.deps.storage.getWorkflow(workflowId);
    if (!workflow?.notifyOnFailure) return;
    this.deps.storage.markWorkflowFailing(workflow.id, error);
    await this.deliver(
      workflow,
      `Queued job moved to the dead-letter queue.\nWorkflow: ${workflow.name}\nReason: ${error}`,
      `[VIGNA] ${workflow.name} job failed`
    );
  }

  /** Closes the loop once a workflow that alerted starts succeeding again. */
  async executionSucceeded(execution: Execution): Promise<void> {
    const state = this.deps.storage.getWorkflowAlertState(execution.workflowId);
    if (!state) return;
    // Clear first so concurrent successes cannot send duplicate recoveries.
    this.deps.storage.clearWorkflowAlertState(execution.workflowId);
    const workflow = await this.deps.storage.getWorkflow(execution.workflowId);
    if (!workflow?.notifyOnFailure) return;
    await this.deliver(
      workflow,
      `Workflow recovered: ${workflow.name}\nExecution: ${execution.id}\nFailing since: ${state.failingSince}\nLast error: ${state.lastError ?? 'unknown'}`,
      `[VIGNA] ${workflow.name} recovered`
    );
  }

  private async deliver(workflow: Workflow, text: string, subject: string): Promise<void> {
    const opts = workflow.notifyOnFailure;
    if (!opts) return;
    const sends: Promise<void>[] = [];

    if (opts.email) {
      const to =
        process.env.FAILURE_NOTIFY_EMAIL ||
        (workflow.userId ? this.deps.userStore.getById(workflow.userId)?.email : undefined);
      if (to) {
        sends.push(
          this.deps
            .sendEmail({ to, subject, text })
            .catch((err) =>
              console.error(
                '[notify] email failed:',
                err instanceof Error ? err.message : err
              )
            )
        );
      }
    }

    if (opts.slack) {
      const webhookUrl = process.env.FAILURE_SLACK_WEBHOOK_URL;
      if (webhookUrl && this.deps.sendSlack) {
        sends.push(
          this.deps
            .sendSlack(webhookUrl, text)
            .catch((err) =>
              console.error(
                '[notify] slack failed:',
                err instanceof Error ? err.message : err
              )
            )
        );
      }
    }

    await Promise.allSettled(sends);
  }
}
