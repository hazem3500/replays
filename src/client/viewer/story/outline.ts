import type { Beat, Story } from './narrate.ts';

export interface StoryChapter {
  /** The page name, or "The run" for a run with no pages. */
  name: string;
  start: number;
  beats: Beat[];
  /** The chapter holding the failing beat: shown open, every other chapter folds to one line. */
  failing: boolean;
  /** "Opened Home, scrolled the product grid and 3 more". */
  summary: string;
}

const lower = (text: string) => (/^[A-Z][a-z]/.test(text) ? text[0]?.toLowerCase() + text.slice(1) : text);

/** "a, b and c": a list a person reads aloud. */
export function listOf(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

function summaryOf(beats: readonly Beat[]): string {
  const texts = beats.map((beat, index) => (index ? lower(beat.text) : beat.text));
  if (texts.length <= 2) return listOf(texts);
  return `${texts.slice(0, 2).join(', ')} and ${texts.length - 2} more`;
}

/**
 * The story's beats grouped by page, so a long run reads as a few lines: the pages before the failure fold to a summary
 * and the failing page stays open. A beat's `chapter` starts a new group.
 */
export function outline(story: Pick<Story, 'beats'>): StoryChapter[] {
  const groups: Array<{ name: string; beats: Beat[] }> = [];
  for (const beat of story.beats) {
    const last = groups.at(-1);
    if (beat.chapter || !last) groups.push({ name: beat.chapter ?? 'The run', beats: [beat] });
    else last.beats.push(beat);
  }
  return groups.map(({ name, beats }) => ({
    name,
    start: beats[0]?.at ?? 0,
    beats,
    failing: beats.some((beat) => beat.failing),
    summary: summaryOf(beats),
  }));
}

const more = (count: number) => `${count} more ${count === 1 ? 'step' : 'steps'}`;
const capitalFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "scrolled the product grid, added the tea to the cart, then 2 more steps": what a page saw, lower case. */
function didList(beats: readonly Beat[], page: string): string | undefined {
  // why: the page name already says where it went, so "On Home the run opened Home" drops the opening.
  const texts = beats.filter((beat) => beat.text !== `Opened ${page}`).map((beat) => lower(beat.text));
  if (!texts.length) return undefined;
  if (texts.length <= 3) return listOf(texts);
  return `${texts.slice(0, 2).join(', ')}, then ${more(texts.length - 2)}`;
}

/** Pages past this many before the failure fold into one "went through" sentence, so the paragraph stays short. */
const SPELLED_PAGES = 2;

/**
 * The run as one paragraph, a sentence per page up to where it broke: "On Home the run scrolled the product grid and
 * added the tea to the cart. On Checkout it entered an email address and typed a coupon code before it broke. 1 more
 * step ran after that." The failure itself is the headline's job, so it is not repeated.
 */
export function narrative(story: Pick<Story, 'beats' | 'failed'>): string | undefined {
  const parts = outline(story);
  const at = parts.findIndex((part) => part.failing);
  const lead = at < 0 ? parts : parts.slice(0, at + 1);
  const folded = lead.slice(0, Math.max(0, lead.length - SPELLED_PAGES - 1));
  const sentences = folded.length ? [`The run went through ${listOf(folded.map((part) => part.name))} first.`] : [];
  for (const part of lead.slice(folded.length)) {
    const failing = part.beats.findIndex((beat) => beat.failing);
    const done = failing < 0 ? part.beats : part.beats.slice(0, failing);
    if (!done.length) continue;
    const who = sentences.length ? 'it' : 'the run';
    const did = didList(done, part.name);
    const end = failing < 0 ? '.' : ' before it broke.';
    if (!did) sentences.push(`${sentences.length ? 'Then it' : 'The run'} opened ${part.name}${end}`);
    else sentences.push(`${part.name === 'The run' ? capitalFirst(who) : `On ${part.name} ${who}`} ${did}${end}`);
  }
  if (!sentences.length) return undefined;
  if (!story.failed) return `${sentences.join(' ')} No request failed and the console logged no errors.`;
  const failingPart = parts[at];
  const after =
    (failingPart ? failingPart.beats.length - failingPart.beats.findIndex((beat) => beat.failing) - 1 : 0) +
    parts.slice(at + 1).reduce((total, part) => total + part.beats.length, 0);
  return after ? `${sentences.join(' ')} ${capitalFirst(more(after))} ran after that.` : sentences.join(' ');
}

/**
 * What the compact card shows: up to two folded pages before the failing one, then the two beats that led to the
 * failure and the failing beat itself. A passing run has nothing to lead into.
 */
export function leadIn(parts: readonly StoryChapter[], pages = 2, beats = 2): StoryChapter[] {
  const at = parts.findIndex((part) => part.failing);
  const part = parts[at];
  if (!part) return [];
  const failing = part.beats.findIndex((beat) => beat.failing);
  const kept = failing < 0 ? part.beats : part.beats.slice(Math.max(0, failing - beats), failing + 1);
  return [...parts.slice(Math.max(0, at - pages), at), { ...part, beats: kept }];
}
