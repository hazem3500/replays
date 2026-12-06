import type { Beat, Story } from './narrate.ts';

export interface StoryChapter {
  /** The page name, or "The run" for a run with no pages. */
  name: string;
  start: number;
  beats: Beat[];
  /** The chapter holding the failing beat: shown open, every other chapter folds to one line. */
  failing: boolean;
  /** "Opened 127.0.0.1, scrolled the product grid and 3 more". */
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

/** What a passing run went through: "Went through 9 steps on Home and Signup without a failed request or console error." */
export function coverage(story: Pick<Story, 'beats' | 'failed'>): string | undefined {
  if (story.failed || !story.beats.length) return undefined;
  const pages = [...new Set(outline(story).map((chapter) => chapter.name))];
  const steps = story.beats.length === 1 ? '1 step' : `${story.beats.length} steps`;
  return `Went through ${steps} on ${listOf(pages)} without a failed request or console error.`;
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
