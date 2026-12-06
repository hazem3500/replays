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

function causeStep(steps: readonly ReplayStep[], failure: ReplayError): Cause['step'] {
  for (let index = steps.length - 1; index >= 0; index--) {
    const value = steps[index]!;
    if (value.at > failure.at || !isAction(value)) continue;
    return failure.at - value.at <= CAUSE_STEP_WINDOW_MS ? { index, value } : undefined;
  }
  return;
}

function causeRequest(network: ReplayBundle['network'], failure: ReplayError) {
  const failed = network.filter(isFailedRequest);
  const named = failure.requestId ? failed.find((entry) => entry.id === failure.requestId) : undefined;
  return named ?? failed.find((entry) => entry.at >= failure.at && entry.at - failure.at <= CONSOLE_ECHO_MS);
}

/** What most likely made `failure` happen: the nearest action within two seconds before it, and the failed request it sent. */
export function findCause(bundle: Pick<ReplayBundle, 'steps' | 'network' | 'console'>, failure: ReplayError): Cause {
  const step = causeStep(bundle.steps, failure);
  const request = causeRequest(bundle.network, failure);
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
