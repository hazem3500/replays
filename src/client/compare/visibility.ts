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
