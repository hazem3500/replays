import type { ReplayError } from '../../issues.ts';

/** How long before the first failure a failed run opens, so the moment that broke it plays into view. */
export const LANDING_LEAD_MS = 1500;
/** A failure this early opens the run from its start: there is nothing worth skipping. */
export const EARLY_FAILURE_MS = 2000;

export interface Landing {
  /** Where the playhead opens. */
  at: number;
  /** The failure it opens for. */
  failure: ReplayError;
}

/**
 * Where a run with failures opens: `lead` before the first one, or its start when that failure is in the first
 * two seconds. Undefined for a run that did not fail.
 */
export function failureLanding(errors: readonly ReplayError[], lead = LANDING_LEAD_MS): Landing | undefined {
  const failure = errors[0];
  if (!failure) return undefined;
  return { at: failure.at < EARLY_FAILURE_MS ? 0 : Math.max(0, failure.at - lead), failure };
}
