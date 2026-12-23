/** A request's path with the parts that identify nothing swapped for `:id`, and the middle cut out when it is too long. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_HEX = /^[0-9a-f]{16,}$/i;
const NUMBER = /^\d+$/;
const SHORT_NUMBER = /^\d{1,6}$/;
const ID_TOKEN = ':id';
const ELLIPSIS = '…';

/** The glyph width of the 12 px monospace label, with a little slack. */
export const LABEL_CHAR_PX = 7.4;

/** A numeric, uuid or long hex segment is an id: it differs per request and says nothing about the endpoint. */
export function isIdSegment(segment: string) {
  return NUMBER.test(segment) || UUID.test(segment) || LONG_HEX.test(segment);
}

/** Short numbers stay visible so two requests that differ only by id can still be told apart. */
function shownSegment(segment: string) {
  if (SHORT_NUMBER.test(segment)) return segment;
  return isIdSegment(segment) ? ID_TOKEN : segment;
}

/** The path's segments with long ids as `:id`; no query, no origin. */
export function labelSegments(path: string) {
  const bare = path.split(/[?#]/)[0] ?? '';
  return bare.split('/').filter(Boolean).map(shownSegment);
}

const join = (segments: readonly string[]) => `/${segments.join('/')}`;

/** A search box's text as the lower-case words every match must contain. */
export function searchWords(text: string) {
  return text.toLowerCase().trim().split(/\s+/).filter(Boolean);
}

/** The segments at `kept` indexes, each run of left-out segments one ellipsis. */
function keepOnly(segments: readonly string[], kept: ReadonlySet<number>) {
  const parts: string[] = [];
  for (const [index, segment] of segments.entries()) {
    if (kept.has(index)) parts.push(segment);
    else if (parts.at(-1) !== ELLIPSIS) parts.push(ELLIPSIS);
  }
  return join(parts);
}

function keptIndexes(segments: readonly string[], hits: readonly number[], prefix: number, suffix: number) {
  const last = segments.length - 1;
  const kept = new Set<number>([0, ...hits]);
  for (let index = 1; index < prefix; index += 1) kept.add(index);
  for (let index = last - suffix + 1; index <= last; index += 1) if (index > 0) kept.add(index);
  return kept;
}

/** Grow the kept prefix while the candidate still fits, so leftover characters show more of the path. */
function fillPrefix(segments: readonly string[], hits: readonly number[], suffix: number, maxChars: number) {
  const last = segments.length - 1;
  let prefix = 1;
  let best = keepOnly(segments, keptIndexes(segments, hits, prefix, suffix));
  while (prefix < last - suffix + 1) {
    const next = keepOnly(segments, keptIndexes(segments, hits, prefix + 1, suffix));
    if (next.length > maxChars) break;
    prefix += 1;
    best = next;
  }
  return best;
}

/**
 * The path to show in `maxChars` characters: short ids kept, long ids as `:id`, short paths unchanged. When the full path
 * would not fit, keep the first segment and as many trailing segments as the budget allows, then fill leftover room from
 * the left, so `/api/…/workspaces/12/search` keeps what names the endpoint and still uses the column.
 * A segment holding one of the search `words` is never cut: it stays between the ellipses (`/api/…/capacities/…/users`).
 * A budget that still cannot fit gets the tightest form; CSS clips the rest. Without a budget nothing is cut.
 */
export function shortenPath(path: string, maxChars?: number, words: readonly string[] = []) {
  const segments = labelSegments(path);
  const full = join(segments);
  if (maxChars === undefined || full.length <= maxChars || segments.length <= 2) return full;
  const lower = full.toLowerCase();
  const wanted = words.filter((word) => lower.includes(word));
  // why: a word that only matches across a slash marks no segment; the label then shortens as without a search.
  const hits = [...segments.keys()].filter((index) => wanted.some((word) => segments[index]?.toLowerCase().includes(word)));
  const last = segments.length - 1;
  let tightest = full;
  for (let suffix = last; suffix >= 1; suffix -= 1) {
    // why: cutting nothing but an ellipsis would only make it longer.
    if (suffix >= last) continue;
    const candidate = fillPrefix(segments, hits, suffix, maxChars);
    if (candidate.length <= maxChars) return candidate;
    tightest = candidate;
  }
  return tightest;
}

/** Whether `text` fits a measured label width. Unmeasured widths count as fitting so the first paint stays complete. */
export function labelFits(text: string, width: number) {
  const budget = charBudget(width, LABEL_CHAR_PX);
  return budget === undefined || text.length <= budget;
}

const hits = (text: string, words: readonly string[]) => words.some((word) => text.toLowerCase().includes(word));

/**
 * What a Network row shows beside its path, and the width left for the path. The query shows only on a search match. The
 * host shows on a match, or once the whole path and the host fit `width` together; an unmeasured row shows neither, and
 * a panel that keeps hosts out of its rows (`hostRoom` false) never shows one. The path gives up only the room the host
 * can take, which the stylesheet caps at `HOST_SHARE` of the row.
 */
export function besideName(
  name: { path: string; query?: string; host?: string },
  words: readonly string[],
  width: number,
  hostRoom = true,
) {
  const query = name.query && hits(name.query, words) ? name.query : '';
  const host = hostRoom && name.host && hostShows(name.path, name.host, words, width) ? name.host : '';
  const hostWidth = host ? Math.min((host.length + 1) * LABEL_CHAR_PX, width * HOST_SHARE) : 0;
  return { query, host, pathWidth: width > 0 ? Math.max(1, width - query.length * LABEL_CHAR_PX - hostWidth) : 0 };
}

/** invariant: matches `max-width` on `.np-host` (network.css). */
const HOST_SHARE = 0.4;

function hostShows(path: string, host: string, words: readonly string[], width: number) {
  return hits(host, words) || (width > 0 && labelFits(`${shortenPath(path)} ${host}`, width));
}

/** Full text for a tooltip or label: method and path, then the query when there is one. */
export function requestTitle(method: string, url: string) {
  return `${method} ${url}`;
}

/** How many characters a monospace label of `width` px holds, at `charWidth` px each; undefined while unmeasured. */
export function charBudget(width: number, charWidth: number) {
  return width > 0 ? Math.max(8, Math.floor(width / charWidth)) : undefined;
}

/** `text` split into the stretches that match one of `words` (any case) and the stretches between. */
export function markWords(text: string, words: readonly string[]): Array<{ text: string; hit: boolean }> {
  const lower = text.toLowerCase();
  const hit = Array.from({ length: text.length }, () => false);
  for (const word of words) {
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) hit.fill(true, at, at + word.length);
  }
  const parts: Array<{ text: string; hit: boolean }> = [];
  for (let index = 0; index < text.length; index += 1) {
    const marked = hit[index] ?? false;
    const previous = parts.at(-1);
    if (previous?.hit === marked) previous.text += text.charAt(index);
    else parts.push({ text: text.charAt(index), hit: marked });
  }
  return parts;
}
