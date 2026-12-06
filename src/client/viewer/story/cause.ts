import type { ReplayBundle, ReplayConsoleEntry, ReplayNetworkEntry, ReplayStep } from '../../../shared/replay.ts';
import { isFailedRequest } from '../../format.ts';
import type { ReplayError } from '../../issues.ts';

/** A step this close before a failure is the likely trigger. */
export const CAUSE_STEP_WINDOW_MS = 2000;
/** A request that starts this soon after the trigger step is the one it sent. */
export const CAUSE_REQUEST_WINDOW_MS = 1500;
/** A console error this soon after the failing request is its echo. */
const CONSOLE_ECHO_MS = 1000;

export interface Cause {
  failure: ReplayError;
  /** The step that probably set it off, with its index in `bundle.steps`. */
  step?: { index: number; value: ReplayStep };
  /** The failed request the step sent. */
  request?: ReplayNetworkEntry;
  /** The console error the failure printed. */
  console?: ReplayConsoleEntry;
  /** `sure`: a step sent the failed request. `probable`: a step came just before, nothing ties them. `unknown`: no step near it. */
  certainty: 'sure' | 'probable' | 'unknown';
}

/** Steps a person did: waits are pauses, folded steps are part of the one before. */
export function isAction(step: ReplayStep): boolean {
  return step.kind !== 'wait' && !step.folded;
}

/** What most likely made `failure` happen: the nearest action within two seconds before it, and the failed request it sent. */
export function findCause(bundle: Pick<ReplayBundle, 'steps' | 'network' | 'console'>, failure: ReplayError): Cause {
  let step: Cause['step'];
  for (let index = bundle.steps.length - 1; index >= 0; index--) {
    const value = bundle.steps[index]!;
    if (value.at > failure.at || !isAction(value)) continue;
    if (failure.at - value.at <= CAUSE_STEP_WINDOW_MS) step = { index, value };
    break;
  }
  const failed = bundle.network.filter(isFailedRequest);
  const request =
    (failure.requestId ? failed.find((entry) => entry.id === failure.requestId) : undefined) ??
    failed.find((entry) => entry.at >= failure.at && entry.at - failure.at <= CONSOLE_ECHO_MS);
  const sent = step && request && request.at >= step.value.at && request.at - step.value.at <= CAUSE_REQUEST_WINDOW_MS;
  const from = request?.at ?? failure.at;
  const console = bundle.console.find((entry) => entry.level === 'error' && entry.at >= from && entry.at - from <= CONSOLE_ECHO_MS);
  return {
    failure,
    ...(step ? { step } : {}),
    ...(request ? { request } : {}),
    ...(console ? { console } : {}),
    certainty: !step ? 'unknown' : sent ? 'sure' : 'probable',
  };
}
