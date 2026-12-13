import { formatStoryTime, parseStory, STORY_LIMITS } from './story.ts';

/**
 * How several writers share one story without losing each other's words. Every save carries the revision it was based
 * on; a stale one is refused (409) with the current text. Appending a note never conflicts. Blocks a person edited in
 * the UI are pinned: a later agent save that changes or drops them is refused, so a rerun cannot overwrite a human.
 */

export interface StoredStory {
  source: string;
  rev: number;
  /** Block ids a person edited by hand; agent saves must leave them as they are. */
  pinned: string[];
  by: string;
  at: string;
}

/** Each block's source lines by id, the unit writers patch and pins protect. */
export function blocksById(source: string): Map<string, string> {
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  const blocks = new Map<string, string>();
  for (const node of parseStory(source).nodes) blocks.set(node.id, lines.slice(node.line - 1, node.end).join('\n'));
  return blocks;
}

/** Ids whose text differs between two versions (added, changed or removed). */
export function changedBlocks(before: string, after: string): string[] {
  const old = before ? blocksById(before) : new Map<string, string>();
  const next = blocksById(after);
  const ids = new Set([...old.keys(), ...next.keys()]);
  return [...ids].filter((id) => old.get(id) !== next.get(id));
}

/** Pinned ids an agent save would change or drop. */
export function pinnedConflicts(before: string, after: string, pinned: readonly string[]): string[] {
  const changed = new Set(changedBlocks(before, after));
  return pinned.filter((id) => changed.has(id));
}

/** One sentence for a note: a single line, no directive start, no HTML brackets, at most the sentence limit. */
export function noteText(text: string): string {
  const line = text.replaceAll(/\s+/g, ' ').replaceAll(/[<>]/g, '').replace(/^:+/, '').trim();
  return line.slice(0, STORY_LIMITS.sentence);
}

const ID_SAFE = /[^a-z0-9-]/g;

/** The story with `::note[at]{by=… id=…} text` appended; the result is parsed, so a bad note never lands. */
export function appendNote(source: string, note: { at: number; text: string; by: string }): string {
  const text = noteText(note.text);
  if (!text) throw new Error('a note needs some words');
  const by = note.by.toLowerCase().replaceAll(ID_SAFE, '-').slice(0, 24) || 'person';
  const taken = new Set(blocksById(source).keys());
  let id = `n-${Math.round(note.at)}`;
  for (let n = 2; taken.has(id); n += 1) id = `n-${Math.round(note.at)}-${n}`;
  const next = `${source.trimEnd()}\n\n::note[${formatStoryTime(note.at)}]{by=${by} id=${id}} ${text}\n`;
  parseStory(next);
  return next;
}
