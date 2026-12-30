import type { OverviewResult } from '../../../../shared/overview.ts';
import { failureKinds } from '../layout/defaults.ts';
import type { GlanceSide } from './content.ts';
import { type GlanceVerdict, tallyResults } from './verdict.ts';

/** What the headline says about a whole comparison: `mixed` when the recordings ended differently. */
export interface ComparisonAnswer {
  result: OverviewResult | 'mixed';
  title: string;
}

const WHAT = {
  requests: 'failed requests',
  errors: 'console errors',
  both: 'failed requests or console errors',
};

/** "6 of 9 replays", or "All 9 replays" when it is every one. */
const subject = (count: number, total: number) => (count === total ? `All ${total} replays` : `${count} of ${total} replays`);

/** What the failing recordings have wrong, from their own rows; empty when one of them failed with nothing counted. */
function whatFailed(verdicts: readonly GlanceVerdict[], sides: readonly GlanceSide[]) {
  let requests = false;
  let errors = false;
  for (const verdict of verdicts) {
    if (verdict.result !== 'fail') continue;
    const side = sides.find((each) => each.id === verdict.sides[0]);
    const kinds = verdict.source === 'facts' && side ? failureKinds(side.data) : { requests: false, errors: false };
    if (!kinds.requests && !kinds.errors) return '';
    requests ||= kinds.requests;
    errors ||= kinds.errors;
  }
  if (requests && errors) return WHAT.both;
  return requests ? WHAT.requests : WHAT.errors;
}

const plural = (count: number, total: number, one: string, many: string) => (count === 1 && count !== total ? one : many);

function failedPhrase(count: number, total: number, what: string) {
  if (!what) return `${subject(count, total)} failed`;
  return `${subject(count, total)} ${plural(count, total, 'has', 'have')} ${what}`;
}

function partialPhrase(count: number, total: number, alongside: boolean) {
  if (alongside) return `${count} partial`;
  return `${subject(count, total)} ${plural(count, total, 'is', 'are')} partial`;
}

function overall(tally: Record<OverviewResult, number>): ComparisonAnswer['result'] {
  const present = (['pass', 'fail', 'partial'] as const).filter((result) => tally[result]);
  return present.length === 1 ? (present[0] ?? 'pass') : 'mixed';
}

/**
 * One answer for many recordings that did not all end the same way: the headline counts them instead of repeating the
 * one on show, so a pass beside "6 with failures" can never be read as the whole story.
 * invariant: every count is exact, and a partial is never folded into a failure.
 */
export function comparisonAnswer(verdicts: readonly GlanceVerdict[], sides: readonly GlanceSide[]): ComparisonAnswer {
  const tally = tallyResults(verdicts);
  const total = sides.length;
  const result = overall(tally);
  if (!tally.fail && !tally.partial) {
    // why: a baseline's own title describes the baseline, never the whole comparison.
    const baselines = new Set(sides.filter((side) => side.baseline).map((side) => side.id));
    const written = verdicts.filter((verdict) => verdict.source !== 'facts' && !baselines.has(verdict.sides[0] ?? ''));
    const title = written[0]?.title;
    const shared = title && written.every((verdict) => verdict.title === title);
    return { result, title: shared ? title : `All ${total} replays pass` };
  }
  const phrases = [
    tally.fail ? failedPhrase(tally.fail, total, whatFailed(verdicts, sides)) : '',
    tally.partial ? partialPhrase(tally.partial, total, tally.fail > 0) : '',
  ];
  return { result, title: phrases.filter(Boolean).join(', ') };
}

/** The headline of an all-pass comparison names how many recordings it covers; one written by an author stays theirs. */
export function everyonePasses(lead: GlanceVerdict, total: number) {
  return lead.source === 'facts' && lead.result === 'pass' ? `${lead.title} in ${total} replays` : lead.title;
}
