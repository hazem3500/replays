export function hiddenReplayIds(search: string): string[] {
  return [...new Set((new URLSearchParams(search).get('hidden') ?? '').split(',').filter(Boolean))];
}

export function shownReplays<T extends { id: string }>(recordings: readonly T[], hidden: readonly string[]): T[] {
  const shown = recordings.filter((recording) => !hidden.includes(recording.id));
  return shown.length ? shown : recordings.slice(0, 1);
}

export function writeHiddenReplays(search: string, hidden: readonly string[]) {
  const params = new URLSearchParams(search);
  if (hidden.length) params.set('hidden', [...new Set(hidden)].join(','));
  else params.delete('hidden');
  const text = params.toString().replaceAll('%2C', ',');
  return text ? `?${text}` : '';
}

/**
 * The run a suite page plays: the requested one, so a recording that expired still says so. Only a run the address
 * hides gives way to one that is shown.
 */
export function playedRun(requested: string | undefined, hidden: readonly string[], shown: readonly { id: string }[]) {
  if (requested === undefined || !hidden.includes(requested)) return requested;
  return shown.find((run) => run.id === requested)?.id ?? shown[0]?.id;
}

/** The address's hidden ids once the recordings on this page are hidden as `next`; recordings of other groups stay hidden. */
export function hiddenAfter(current: readonly string[], recordings: readonly { id: string }[], next: readonly string[]) {
  return [...current.filter((id) => !recordings.some((recording) => recording.id === id)), ...next];
}
