import type { ReplayBundle } from '../../../shared/replay.ts';

export interface Chapter {
  /** A short page name: "Checkout", "Home". */
  name: string;
  path: string;
  start: number;
  end: number;
}

/** rrweb's Meta event: the page's address, written on every load. */
const META = 4;

function pathOf(url: string): string | undefined {
  try {
    return new URL(url).pathname;
  } catch {
    return undefined;
  }
}

/** "/checkout.html" reads "Checkout", "/settings/team-members" reads "Team members", "/orders/42" reads "Orders", "/" reads "Home". */
export function pageName(path: string): string {
  const words = path
    .split('/')
    .map((segment) =>
      safeDecode(segment)
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/[-_]+/g, ' ')
        .trim(),
    )
    .filter((segment) => segment && !/^(?:index|[\d ]+|[0-9a-f-]{16,})$/i.test(segment))
    .at(-1);
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Home';
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function metaHref(event: ReplayBundle['events'][number]) {
  if (event.type !== META) return;
  const data: unknown = event.data;
  if (typeof data !== 'object' || data === null || !('href' in data)) return;
  return typeof data.href === 'string' ? data.href : undefined;
}

function visitsOf(bundle: Pick<ReplayBundle, 'events' | 'steps' | 'meta'>) {
  const first = bundle.events[0]?.timestamp ?? 0;
  const visits: Array<{ at: number; path: string }> = [];
  for (const event of bundle.events) {
    const href = metaHref(event);
    const path = href === undefined ? undefined : pathOf(href);
    if (path !== undefined) visits.push({ at: Math.max(0, event.timestamp - first), path });
  }
  for (const step of bundle.steps) {
    const path = step.url ? pathOf(step.url) : undefined;
    if (path !== undefined) visits.push({ at: step.at, path });
  }
  if (!visits.length) visits.push({ at: 0, path: pathOf(bundle.meta.url) ?? '/' });
  return visits.sort((left, right) => left.at - right.at);
}

/** The pages the run visited, one chapter per change of path, in time order. */
export function chapters(bundle: Pick<ReplayBundle, 'events' | 'steps' | 'meta'>): Chapter[] {
  const out: Chapter[] = [];
  for (const visit of visitsOf(bundle)) {
    const last = out.at(-1);
    if (last?.path === visit.path) continue;
    if (last) last.end = visit.at;
    out.push({ name: pageName(visit.path), path: visit.path, start: out.length ? visit.at : 0, end: bundle.meta.duration });
  }
  return out;
}

/** The chapter playing at `at`. */
export function chapterAt(list: readonly Chapter[], at: number): Chapter | undefined {
  return list.findLast((chapter) => chapter.start <= at) ?? list[0];
}
