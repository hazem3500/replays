import type { UntilOptions } from './types.ts';

export const WAIT_FOR_TIMEOUT_WARN_MS = 500;
const DEFAULT_UNTIL_TIMEOUT_MS = 15_000;
const DEFAULT_UNTIL_INTERVAL_MS = 50;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Polls `fn` until it returns a truthy value or `timeout` elapses. Condition-based waiting replaces fixed sleeps so
 * scripts finish as soon as the app reaches the expected state.
 */
export async function until<T>(
  fn: () => T | Promise<T>,
  options: UntilOptions = {},
): Promise<Exclude<T, false | null | undefined | 0 | ''>> {
  const timeout = options.timeout ?? DEFAULT_UNTIL_TIMEOUT_MS;
  const interval = options.interval ?? DEFAULT_UNTIL_INTERVAL_MS;
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error('until timeout must be a positive number of milliseconds');
  if (!Number.isFinite(interval) || interval <= 0) throw new Error('until interval must be a positive number of milliseconds');
  const deadline = Date.now() + timeout;
  let lastError: unknown;
  while (true) {
    try {
      const value = await fn();
      if (value) return value as Exclude<T, false | null | undefined | 0 | ''>;
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await pause(Math.min(interval, remaining));
  }
  const detail = lastError instanceof Error ? `: ${lastError.message}` : '';
  const target = options.message ? ` for ${options.message}` : '';
  throw new Error(`timed out waiting${target} after ${timeout} ms${detail}`);
}

/**
 * Wraps a Playwright page so calls to `waitForTimeout(ms)` above 500 ms emit a warning encouraging condition waits.
 */
export function guardWaitForTimeout<T extends { waitForTimeout(timeout: number): Promise<void> }>(
  page: T,
  onWarn: (message: string) => void,
): T {
  return new Proxy(page, {
    get(target, property, receiver) {
      if (property === 'waitForTimeout') {
        return (timeout: number) => {
          if (typeof timeout === 'number' && timeout > WAIT_FOR_TIMEOUT_WARN_MS) {
            onWarn(
              `waitForTimeout(${timeout} ms) exceeds ${WAIT_FOR_TIMEOUT_WARN_MS} ms; prefer condition waits (locator.waitFor, waitForResponse, until)`,
            );
          }
          return target.waitForTimeout(timeout);
        };
      }
      const value: unknown = Reflect.get(target, property, receiver);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
