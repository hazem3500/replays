import { shortValues } from './context.ts';

/** Shorter than this and a cut name no longer tells recordings apart; the column's ellipsis takes over. */
const MIN_CHARS = 9;
const CHAR_WIDTH = 6;
/** The swatch, its gap and the cell's right padding. */
const CHROME = 26;

/** How many characters of a name a column `width` px wide shows on one line. */
export const charsFor = (width: number) => Math.max(MIN_CHARS, Math.floor((width - CHROME) / CHAR_WIDTH));

/**
 * The recordings' names cut to `chars` characters, in the middle, keeping the part that tells each from the others:
 * "Dark mode, link readable" and "Dark mode, keyboard focus" stay apart where a plain ellipsis would make them the same.
 */
export const columnNames = (names: readonly string[], chars: number): string[] =>
  shortValues(names, chars).map((value, index) => value ?? names[index] ?? '');
