import type { BlockV2, OverviewSpecV2 } from './overview-v2.ts';
import { resolveSeries, type SeriesSource } from './overview-series.ts';
import { formatClock } from './replay.ts';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * The Overview a recording shows when nobody wrote one: built only from what was recorded, the same every time, and
 * never worded by a model. It leads with the outcome, points at the first failure, then lays the session out in time.
 */
export function defaultOverview(source: SeriesSource & { duration: number }): OverviewSpecV2 {
  const failed = resolveSeries('network.failed', undefined, source).points;
  const errors = resolveSeries('console.errors', undefined, source).points;
  const first = [...failed, ...errors].sort((a, b) => a.at - b.at)[0];
  const trouble = failed.length + errors.length > 0;
  const blocks: BlockV2[] = [
    {
      id: 'default-verdict',
      type: 'verdict',
      tone: trouble ? 'fail' : 'pass',
      title: trouble ? `${plural(failed.length, 'failed request')}, ${plural(errors.length, 'console error')}` : 'No failures recorded',
      text: `${plural(source.steps.length, 'step')} in ${formatClock(source.duration)}.`,
    },
  ];
  if (first)
    blocks.push({
      id: 'default-first-failure',
      type: 'moment',
      at: first.at,
      title: 'First failure',
      text: first.label,
      action: { do: 'seek', at: first.at },
    });
  blocks.push(
    {
      id: 'default-failed',
      type: 'counter',
      label: 'Failed so far',
      series: 'network.failed',
      agg: 'count',
      good: 'zero',
      action: { do: 'open', tab: 'network', filter: { status: '4xx' } },
    },
    {
      id: 'default-errors',
      type: 'counter',
      label: 'Errors so far',
      series: 'console.errors',
      agg: 'count',
      good: 'zero',
      action: { do: 'open', tab: 'console' },
    },
    { id: 'default-requests', type: 'counter', label: 'Requests so far', series: 'network.requests', agg: 'count' },
    { id: 'default-rate', type: 'chart', title: 'Requests per second', series: 'network.requests', agg: 'rate', unit: '/s' },
    { id: 'default-track', type: 'track', series: ['steps', 'network.failed', 'console.errors'] },
  );
  if (source.steps.length) blocks.push({ id: 'default-steps', type: 'steps', title: 'Steps', live: 'tick' });
  return { version: 2, blocks };
}
