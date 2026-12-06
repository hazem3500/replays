import type { ReplayFirstError } from '../../shared/replay.ts';
import type { ReviewSuiteIndexRun, SuiteOverallStatus } from '../../shared/review-suite.ts';
import { serviceName } from '../viewer/story/narrate.ts';

const runs = (count: number) => (count === 1 ? '1 run' : `${count} runs`);

/** The verdict in words, matching the home row: "1 of 4 failed", "All 4 passed", "2 of 4 running". */
export function verdictHeadline(list: ReadonlyArray<Pick<ReviewSuiteIndexRun, 'status'>>, overall: SuiteOverallStatus) {
  const count = (status: string) => list.filter((run) => run.status === status).length;
  const total = list.length;
  if (overall === 'Waiting') return 'No runs yet';
  if (overall === 'Failed') return `${count('failed')} of ${total} failed`;
  if (overall === 'Running') return `${count('running')} of ${total} running`;
  if (overall === 'Partial') return `${total - count('passed')} of ${total} unfinished`;
  return total === 1 ? 'Passed' : `All ${total} passed`;
}

/** The answer to "can we ship?", in one plain sentence under the headline. */
export function shipVerdict(list: ReadonlyArray<Pick<ReviewSuiteIndexRun, 'status'>>, overall: SuiteOverallStatus) {
  const count = (status: string) => list.filter((run) => run.status === status).length;
  if (overall === 'Waiting') return 'Nothing to check yet.';
  if (overall === 'Failed')
    return `Not ready to ship. Fix ${count('failed') === 1 ? 'the failed run' : `the ${runs(count('failed'))} that failed`} first.`;
  if (overall === 'Running') return `Too early to say. ${runs(count('running'))} still going.`;
  if (overall === 'Partial') return `Not sure yet. ${runs(list.length - count('passed'))} didn't finish.`;
  return list.length === 1 ? 'Ready to ship. The run passed.' : 'Ready to ship. Every run passed.';
}

const REQUEST = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)\s+(.*)$/i;

/**
 * A run's first error as a sentence a person reads: "A request to the coupon service got a 404." in place of
 * "Failed request: POST https://shop.example/api/coupons 404". Falls back to the message when it does not parse.
 */
export function errorSentence(error: ReplayFirstError | undefined): string {
  if (!error) return 'Failed without a recorded error.';
  if (error.kind === 'console') return `The page logged an error: ${error.message.replace(/[.\s]+$/, '')}.`;
  const match = error.message.match(REQUEST);
  if (!match) return `A request failed: ${error.message}`;
  const [, , url = '', status = ''] = match;
  const service = serviceName(url);
  const code = status.match(/^\d{3}\b/)?.[0];
  return code ? `A request to the ${service} got a ${code}.` : `A request to the ${service} got no answer.`;
}
