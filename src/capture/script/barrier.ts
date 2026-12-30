const DEFAULT_BARRIER_TIMEOUT_MS = 60_000;

function reasonOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'unknown error';
}

interface Round {
  readonly label: string;
  readonly firstSide: string;
  readonly arrived: Set<string>;
  readonly promise: Promise<void>;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/**
 * Synchronizes multiple recording sides at each named step so paired timelines and videos stay aligned. Any side error,
 * label mismatch, early exit or timeout aborts all waiting sides instead of deadlocking.
 */
export class StepBarrier {
  private readonly sides: readonly string[];
  private readonly timeoutMs: number;
  private readonly rounds = new Map<string, Round>();
  private readonly left = new Set<string>();
  private abortError: Error | undefined;

  constructor(sides: readonly string[], timeoutMs = DEFAULT_BARRIER_TIMEOUT_MS) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('barrier timeout must be a positive number of milliseconds');
    this.sides = [...sides];
    this.timeoutMs = timeoutMs;
  }

  /** Wait until every side reaches the step at `stepIndex` with the same `label`. */
  arrive(stepIndex: number, side: string, label: string): Promise<void> {
    return this.enter(`step:${stepIndex}`, side, label, `step ${stepIndex + 1} "${label}"`);
  }

  /** Wait until every side reaches a named phase boundary (such as recording start). */
  sync(phase: string, side: string): Promise<void> {
    return this.enter(`phase:${phase}`, side, phase, `phase "${phase}"`);
  }

  /** Record that `side` left the case (finished or failed), aborting any peers stuck waiting for it. */
  leave(side: string, error?: unknown): void {
    if (this.sides.length <= 1) return;
    this.left.add(side);
    if (error !== undefined) {
      const reason = reasonOf(error);
      this.abort(new Error(`lockstep aborted because side "${side}" failed: ${reason}`));
      return;
    }
    for (const round of this.rounds.values()) {
      if (!round.arrived.has(side)) {
        this.abort(new Error(`lockstep step mismatch: side "${side}" finished before reaching "${round.label}"`));
        return;
      }
    }
  }

  private enter(key: string, side: string, label: string, description: string): Promise<void> {
    if (this.sides.length <= 1) return Promise.resolve();
    if (this.abortError) return Promise.reject(this.abortError);
    if (!this.sides.includes(side)) return Promise.reject(new Error(`unknown lockstep side "${side}"`));

    const gone = this.sides.find((candidate) => candidate !== side && this.left.has(candidate));
    if (gone) {
      const early = new Error(`lockstep step mismatch: side "${gone}" finished before reaching "${label}"`);
      this.abort(early);
      return Promise.reject(early);
    }

    let round = this.rounds.get(key);
    if (!round) {
      round = this.createRound(key, side, label, description);
      this.rounds.set(key, round);
    } else if (round.label !== label) {
      const mismatch = new Error(
        `lockstep step mismatch: side "${round.firstSide}" reached "${round.label}", side "${side}" reached "${label}"`,
      );
      this.abort(mismatch);
      return Promise.reject(mismatch);
    } else if (round.arrived.has(side)) {
      const duplicate = new Error(`side "${side}" arrived twice at ${description}`);
      this.abort(duplicate);
      return Promise.reject(duplicate);
    }

    round.arrived.add(side);
    if (round.arrived.size === this.sides.length) {
      clearTimeout(round.timer);
      this.rounds.delete(key);
      round.resolve();
    }
    return round.promise;
  }

  private createRound(key: string, firstSide: string, label: string, description: string): Round {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // why: prevent an unhandled rejection when a peer aborts before another side awaits this round.
    promise.catch(() => null);
    const timer = setTimeout(() => {
      const missing = this.sides.filter((candidate) => !round.arrived.has(candidate));
      this.abort(new Error(`lockstep timed out after ${this.timeoutMs} ms waiting for ${missing.join(', ')} at ${description}`));
    }, this.timeoutMs);
    const round: Round = { label, firstSide, arrived: new Set(), promise, resolve, reject, timer };
    this.rounds.set(key, round);
    return round;
  }

  private abort(error: Error): void {
    if (this.abortError) return;
    this.abortError = error;
    for (const round of this.rounds.values()) {
      clearTimeout(round.timer);
      round.reject(error);
    }
    this.rounds.clear();
  }
}
