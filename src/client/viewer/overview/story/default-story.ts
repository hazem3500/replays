import type { OverviewStorySpec } from '../../../../shared/overview.ts';
import { formatStoryTime } from '../../../../shared/story.ts';
import { isStoryStep, type OverviewData } from '../resolve.ts';

const MAX_MOMENTS = 12;

/** invariant: compared by identity. Stands in for "no story yet"; the panel builds the text from the run it shows. */
export const DEFAULT_STORY: OverviewStorySpec = Object.freeze({ version: 2, format: 'story', source: '' });
const plain = (text: string) =>
  text
    .replaceAll(/[<>[\]`{}]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The story a recording shows before anyone writes one: built only from what was captured (steps, failed requests,
 * console errors), the same input always giving the same text. No model writes it; it is a starting point to edit.
 */
export function defaultStory(data: OverviewData, title: string | undefined): string {
  const steps = data.steps.map((step, index) => ({ step, index })).filter(({ step }) => isStoryStep(step) && step.kind !== 'wait');
  const failed = data.requests.filter((request) => request.failed);
  const errors = data.console.filter((entry) => entry.level === 'error');
  const firstFailure = failed[0];
  const lines = ['---', 'story: 1', ...(title ? [`title: ${plain(title)}`] : []), '---', ''];
  if (failed.length || errors.length) {
    const parts = [
      failed.length ? `${plural(failed.length, 'request', 'requests')} failed` : '',
      errors.length ? `${plural(errors.length, 'console error', 'console errors')}` : '',
    ];
    lines.push(`::verdict[fail] ${parts.filter(Boolean).join(' and ')} in ${plural(steps.length, 'step', 'steps')}.`);
  } else lines.push(`::verdict[info] ${plural(steps.length, 'step', 'steps')}, no failed requests or console errors.`);
  lines.push(
    '',
    '::counter{series=network.failed label="Failed requests" good=zero}',
    '::counter{series=console.errors label="Console errors" good=zero}',
  );
  lines.push('::track{series="steps network.failed console.errors"}', '');
  for (const { step, index } of steps.slice(0, MAX_MOMENTS)) {
    const failure =
      firstFailure && firstFailure.at >= step.at && !steps.some((next) => next.step.at > step.at && next.step.at <= firstFailure.at);
    lines.push(
      `::moment[${formatStoryTime(step.at)}]{step=${index}${failure ? ' tab=network filter=failed' : ''}} ${plain(step.label) || `Step ${index + 1}`}`,
    );
    if (failure) {
      lines.push(`::still[${formatStoryTime(firstFailure.at + 40)}]`);
      lines.push(
        `\`${plain(`${firstFailure.method} ${new URL(firstFailure.url, 'http://x').pathname}`)}\` answered ${firstFailure.status ?? 'with an error'}.`,
      );
    }
  }
  if (steps.length > MAX_MOMENTS) lines.push('', `${steps.length - MAX_MOMENTS} more steps are in the steps list.`);
  return `${lines.join('\n')}\n`;
}
