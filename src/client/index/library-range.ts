export type LibraryRange = { kind: 'today' | 'week' | 'month' | 'all' } | { kind: 'custom'; from: string; to: string };

/** why: a quiet week would open home on an empty list; the newest runs, however old, answer "what needs me?". */
export const DEFAULT_LIBRARY_RANGE: LibraryRange = { kind: 'all' };

export function isDefaultRange(range: LibraryRange): boolean {
  return range.kind === DEFAULT_LIBRARY_RANGE.kind;
}

function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function customRange(from: string, to: string): LibraryRange | undefined {
  return isDay(from) && isDay(to) && from <= to ? { kind: 'custom', from, to } : undefined;
}

export function libraryRange(search: string): LibraryRange {
  const params = new URLSearchParams(search);
  const kind = params.get('date');
  if (kind === 'today' || kind === 'week' || kind === 'month' || kind === 'all') return { kind };
  if (kind === 'custom') return customRange(params.get('from') ?? '', params.get('to') ?? '') ?? DEFAULT_LIBRARY_RANGE;
  return DEFAULT_LIBRARY_RANGE;
}

export function rangeLabel(range: LibraryRange): string {
  if (range.kind === 'custom') return 'Custom dates';
  if (range.kind === 'all') return 'Any time';
  if (range.kind === 'today') return 'Today';
  return range.kind === 'month' ? 'Last 30 days' : 'Last 7 days';
}

export function librarySearch(search: string, range: LibraryRange, showEmpty: boolean) {
  const params = new URLSearchParams(search);
  if (!isDefaultRange(range)) params.set('date', range.kind);
  if (range.kind === 'custom') {
    params.set('from', range.from);
    params.set('to', range.to);
  }
  if (showEmpty) params.set('empty', '1');
  return params.size ? `?${params}` : '';
}

function dayAt(date: Date, offset: number, local: boolean): Date {
  return local
    ? new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset)
    : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + offset));
}

function customDay(value: string, offset: number, local: boolean) {
  const date = new Date(`${value}T00:00:00${local ? '' : 'Z'}`);
  return dayAt(date, offset, local);
}

export function libraryRequest(search: string, local: boolean, linked: Readonly<Record<string, string>> = {}, now = new Date()) {
  const params = new URLSearchParams(search);
  const range = libraryRange(search);
  const daysByRange = { today: 1, week: 7, month: 30, all: 7, custom: 7 };
  const days = daysByRange[range.kind];
  const from = range.kind === 'custom' ? customDay(range.from, 0, local) : dayAt(now, 1 - days, local);
  const to = range.kind === 'custom' ? customDay(range.to, 1, local) : dayAt(now, 1, local);
  params.delete('date');
  params.delete('from');
  params.delete('to');
  params.delete('settings');
  if (!params.has('profile') && params.has('purpose')) params.set('profile', params.get('purpose') ?? '');
  params.delete('purpose');
  params.set('library', '1');
  params.delete('after');
  params.delete('before');
  if (range.kind !== 'all') {
    params.set('after', from.toISOString());
    params.set('before', to.toISOString());
  }
  for (const [id, value] of Object.entries(linked)) if (value) params.set(`handle.${id}`, value);
  params.sort();
  return params.toString();
}
