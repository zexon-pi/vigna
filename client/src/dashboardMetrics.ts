type RunStatus = 'running' | 'success' | 'error' | 'waiting_approval' | 'paused';
type TimedRun = { startedAt: string; status: RunStatus };

export function runsInPeriod<T extends TimedRun>(runs: T[], days: number, now = Date.now()): T[] {
  const start = now - days * 86_400_000;
  return runs.filter((run) => {
    const time = Date.parse(run.startedAt);
    return Number.isFinite(time) && time >= start && time <= now;
  });
}

export function workflowRunStatus(runs: TimedRun[]): 'Running' | 'Error' | 'Idle' {
  if (runs.some((run) => run.status === 'running')) return 'Running';
  const latest = [...runs].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  return latest?.status === 'error' ? 'Error' : 'Idle';
}

export function dailyRunCounts(runs: TimedRun[], days = 7, now = new Date()): number[] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Array.from({ length: days }, (_, index) => {
    const start = new Date(today);
    start.setDate(start.getDate() - (days - 1 - index));
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return runs.filter((run) => {
      const time = Date.parse(run.startedAt);
      return time >= start.getTime() && time < end.getTime() && time <= now.getTime();
    }).length;
  });
}
