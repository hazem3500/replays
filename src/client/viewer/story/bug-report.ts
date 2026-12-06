import { formatClock, type ReplayBundle, type ReplayStep } from '../../../shared/replay.ts';
import { copyText } from '../../clipboard.ts';
import { timePermalink } from '../../permalink.ts';
import { isAction } from './cause.ts';
import { shortPath, statusText, type Story } from './narrate.ts';

/**
 * A bug report to paste into a ticket: the story's headline, a link to the failing moment, the steps that led there and
 * what failed. Step labels, paths and status codes only, never a typed value.
 */
export function bugReport(bundle: Pick<ReplayBundle, 'meta' | 'steps'>, story: Story, link: string): string {
  const cause = story.cause;
  const until = cause?.step?.index ?? (cause ? bundle.steps.findLastIndex((step) => step.at <= cause.failure.at) : bundle.steps.length - 1);
  const steps = bundle.steps.slice(0, until + 1).filter(isAction);
  const lines = [`## ${bundle.meta.title}`, '', story.headline, '', `Replay: ${link}`];
  if (steps.length) lines.push('', '### Steps to reproduce', ...steps.map((step, index) => `${index + 1}. ${step.label}`));
  if (cause) {
    lines.push('', `### What failed at ${formatClock(cause.failure.at)}`);
    if (cause.request)
      lines.push(`- Request: \`${cause.request.method} ${shortPath(cause.request.url)}\` answered ${statusText(cause.request)}`);
    if (cause.console) lines.push(`- Console: \`${cause.console.message}\``);
    if (!cause.request && !cause.console) lines.push(`- ${cause.failure.label}`);
    if (cause.step?.value.selector) lines.push(`- Target: \`${cause.step.value.selector}\``);
  }
  return `${lines.join('\n')}\n`;
}

/** Copies the bug report, linked at the failure (or the start of a run that passed), and says whether it worked. */
export function copyStoryReport(
  bundle: Pick<ReplayBundle, 'meta'>,
  story: Story,
  steps: readonly ReplayStep[],
  notify: (message: string) => void,
) {
  const link = timePermalink(location.href, story.cause?.failure.at ?? 0);
  void copyText(bugReport({ meta: bundle.meta, steps: [...steps] }, story, link)).then((copied) =>
    notify(copied ? 'Bug report copied' : 'Could not copy the bug report'),
  );
}
