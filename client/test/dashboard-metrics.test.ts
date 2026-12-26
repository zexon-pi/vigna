import { describe, expect, it } from 'vitest';
import { dailyRunCounts, runsInPeriod, workflowRunStatus } from '../src/dashboardMetrics';

const now = new Date(2026, 11, 20, 12);
const run = (daysAgo: number, status: 'running' | 'success' | 'error') => ({
  startedAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
  status,
});

describe('dashboard metrics', () => {
  it('excludes old, future and invalid runs from the selected period', () => {
    const runs = [run(0, 'success'), run(2, 'error'), run(-1, 'running'),
      { startedAt: 'invalid', status: 'success' as const }];
    expect(runsInPeriod(runs, 1, now.getTime())).toEqual([runs[0]]);
  });

  it('uses actual run state and the latest result', () => {
    expect(workflowRunStatus([])).toBe('Idle');
    expect(workflowRunStatus([run(2, 'error'), run(1, 'success')])).toBe('Idle');
    expect(workflowRunStatus([run(2, 'success'), run(1, 'error')])).toBe('Error');
    expect(workflowRunStatus([run(2, 'running'), run(1, 'error')])).toBe('Running');
  });

  it('counts runs in calendar-day buckets', () => {
    expect(dailyRunCounts([run(0, 'success'), run(1, 'error'), run(-1, 'running')], 3, now))
      .toEqual([0, 1, 1]);
  });
});
