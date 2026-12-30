/**
 * Runs normal cases in parallel up to `concurrency`, then runs cases marked `timing: true` one at a time after all
 * parallel work has finished. Output order always matches `cases`.
 */
export async function scheduleCases<T extends { readonly timing?: boolean }, R>(
  cases: readonly T[],
  concurrency: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('concurrency must be a positive integer');
  const results: R[] = Array.from({ length: cases.length });
  const parallel: Array<{ index: number; item: T }> = [];
  const exclusive: Array<{ index: number; item: T }> = [];
  for (const [index, item] of cases.entries()) {
    if (item.timing) exclusive.push({ index, item });
    else parallel.push({ index, item });
  }

  let cursor = 0;
  const workerCount = Math.min(concurrency, parallel.length);
  const worker = async () => {
    while (cursor < parallel.length) {
      const next = parallel[cursor];
      cursor += 1;
      if (!next) return;
      results[next.index] = await run(next.item);
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  for (const entry of exclusive) {
    results[entry.index] = await run(entry.item);
  }
  return results;
}
