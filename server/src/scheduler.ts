import cron, { type ScheduledTask } from 'node-cron';
import type { CronTriggerConfig, Workflow } from '@automate/shared';

export type CronFireHandler = (workflow: Workflow, nodeId: string) => Promise<void>;

export class CronScheduler {
  private tasks = new Map<string, ScheduledTask[]>();

  constructor(private onFire: CronFireHandler) {}

  syncAll(workflows: Workflow[]): void {
    this.stopAll();
    for (const wf of workflows) {
      this.syncWorkflow(wf);
    }
  }

  syncWorkflow(workflow: Workflow): void {
    const existing = this.tasks.get(workflow.id) ?? [];
    for (const task of existing) {
      task.stop();
    }
    this.tasks.delete(workflow.id);

    if (!workflow.active) return;

    const cronNodes = workflow.nodes.filter((n) => n.data.kind === 'trigger:cron');
    const scheduled: ScheduledTask[] = [];

    for (const node of cronNodes) {
      const cfg = node.data.config as CronTriggerConfig;
      if (!cfg.expression || !cron.validate(cfg.expression)) {
        continue;
      }
      const task = cron.schedule(cfg.expression, () => {
        void this.onFire(workflow, node.id);
      });
      scheduled.push(task);
    }

    if (scheduled.length > 0) {
      this.tasks.set(workflow.id, scheduled);
    }
  }

  stopAll(): void {
    for (const list of this.tasks.values()) {
      for (const task of list) {
        task.stop();
      }
    }
    this.tasks.clear();
  }
}
