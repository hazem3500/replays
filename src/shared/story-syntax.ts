/**
 * The small pieces of story text below the block level: times, `key=value` attributes and inline text. Inline text is
 * plain words plus `code`, [links](https://… or #t=0:07.1) and `{{bindings}}` to playback state. Anything that looks
 * like HTML is an error, never passed through.
 */

export class StorySyntaxError extends Error {
  readonly line: number;
  readonly column: number;
  readonly reason: string;
  constructor(line: number, column: number, reason: string) {
    super(`${line}:${column}: ${reason}`);
    this.line = line;
    this.column = column;
    this.reason = reason;
  }
}

export const STORY_BINDINGS = [
  'currentTime',
  'duration',
  'remaining',
  'playing',
  'currentStep.index',
  'currentStep.id',
  'currentStep.label',
  'focusedSide',
] as const;
export type StoryBinding = (typeof STORY_BINDINGS)[number];

export type StoryInline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'bind'; name: StoryBinding }
  | { kind: 'link'; text: string; href: string }
  | { kind: 'seek'; text: string; at: number };

/** `::name[bracket]{attrs} rest`, or `:::when{…}`. */
export const DIRECTIVE = /^(:{2,3})([a-z]*)(?:\[([^\]]*)\])?(?:\{([^}]*)\})?(?:\s+(.*))?$/;

const TIME = /^(?:(\d{1,3}):)?(\d{1,2}(?:\.\d{1,3})?)$|^(\d+(?:\.\d+)?)(ms|s)$/;

/** `0:07.1`, `7.1s`, `7129ms` or `1:02:03` style minutes, to milliseconds. */
export function parseStoryTime(value: string, line: number, column: number): number {
  const match = TIME.exec(value.trim());
  if (!match) throw new StorySyntaxError(line, column, `"${value}" is not a time; write 0:07.1, 7.1s or 7129ms`);
  const [, minutes, seconds, amount, unit] = match;
  if (amount !== undefined) return Math.round(Number(amount) * (unit === 's' ? 1000 : 1));
  if (minutes === undefined) return Math.round(Number(seconds) * 1000);
  if (Number(seconds) >= 60) throw new StorySyntaxError(line, column, `"${value}": seconds must be under 60`);
  return Math.round((Number(minutes) * 60 + Number(seconds)) * 1000);
}

/** The time the way a writer would type it: `0:07.1`. */
export function formatStoryTime(ms: number): string {
  const tenths = Math.max(0, Math.round(ms / 100));
  const minutes = Math.floor(tenths / 600);
  const seconds = (tenths % 600) / 10;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
}

const ATTRIBUTE = /\s*([a-z]+)=(?:"([^"]*)"|([^\s"]+))/y;

/** `key=value key="two words"`, each value with the column it starts at. Unknown or repeated keys are errors. */
export function parseAttributes(
  text: string,
  line: number,
  column: number,
  allowed: readonly string[],
): Map<string, { value: string; column: number }> {
  const attrs = new Map<string, { value: string; column: number }>();
  ATTRIBUTE.lastIndex = 0;
  while (ATTRIBUTE.lastIndex < text.length) {
    const start = ATTRIBUTE.lastIndex;
    if (!text.slice(start).trim()) break;
    const match = ATTRIBUTE.exec(text);
    if (!match) throw new StorySyntaxError(line, column + start, 'attributes are key=value or key="some words"');
    const [whole, key = '', quoted, bare] = match;
    const at = column + start + whole.indexOf(key);
    if (!allowed.includes(key))
      throw new StorySyntaxError(
        line,
        at,
        allowed.length ? `unknown attribute "${key}"; use ${allowed.join(', ')}` : `this directive takes no attributes`,
      );
    if (attrs.has(key)) throw new StorySyntaxError(line, at, `"${key}" is set twice`);
    const value = quoted ?? bare ?? '';
    if (/[<>]/.test(value)) throw new StorySyntaxError(line, at, 'attribute values cannot hold < or >');
    attrs.set(key, { value, column: at + key.length + 1 });
  }
  return attrs;
}

const SAFE_LINK = /^https?:\/\/[^\s<>"']+$/;

/** One line of prose to inline pieces. Errors point at the column of the offending character. */
export function parseInline(text: string, line: number, column: number): StoryInline[] {
  const out: StoryInline[] = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push({ kind: 'text', text: plain });
    plain = '';
  };
  let index = 0;
  while (index < text.length) {
    const char = text[index] ?? '';
    const col = column + index;
    if (char === '<' && /[a-zA-Z/!?]/.test(text[index + 1] ?? ''))
      throw new StorySyntaxError(line, col, 'raw HTML is not allowed; write plain text, `code` or a [link](https://…)');
    if (char === '`') {
      const close = text.indexOf('`', index + 1);
      if (close < 0) throw new StorySyntaxError(line, col, 'this `code` is never closed');
      flush();
      out.push({ kind: 'code', text: text.slice(index + 1, close) });
      index = close + 1;
      continue;
    }
    if (text.startsWith('{{', index)) {
      const close = text.indexOf('}}', index);
      if (close < 0) throw new StorySyntaxError(line, col, 'this {{binding}} is never closed');
      const name = text.slice(index + 2, close).trim();
      if (!(STORY_BINDINGS as readonly string[]).includes(name))
        throw new StorySyntaxError(line, col + 2, `unknown binding "${name}"; use ${STORY_BINDINGS.join(', ')}`);
      flush();
      out.push({ kind: 'bind', name: name as StoryBinding });
      index = close + 2;
      continue;
    }
    if (char === '[') {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(text.slice(index));
      if (link) {
        const [whole, label = '', href = ''] = link;
        flush();
        if (href.startsWith('#t='))
          out.push({ kind: 'seek', text: label, at: parseStoryTime(href.slice(3), line, col + label.length + 6) });
        else if (SAFE_LINK.test(href)) out.push({ kind: 'link', text: label, href });
        else throw new StorySyntaxError(line, col + label.length + 3, 'links go to https:// or http:// pages, or #t=0:07.1 to seek');
        index += whole.length;
        continue;
      }
    }
    plain += char;
    index += 1;
  }
  flush();
  return out;
}

/** The inline pieces back to plain words, for redaction, search and lint. */
export const inlineText = (inline: readonly StoryInline[]) =>
  inline.map((part) => (part.kind === 'bind' ? `{{${part.name}}}` : part.text)).join('');

/**
 * The source with its prose cleaned by `clean` (redaction rules) line by line: sentences and directive titles change,
 * directives, attributes, times and front matter stay as written so the story still parses the same way.
 */
export function redactStorySource(source: string, clean: (text: string) => string): string {
  let inFront = false;
  return source
    .split('\n')
    .map((raw, index) => {
      if (raw.trim() === '---' && (index === 0 || inFront)) {
        inFront = index === 0;
        return raw;
      }
      if (inFront) return raw.startsWith('title:') ? `title: ${clean(raw.slice(6).trim())}` : raw;
      if (!raw.trim() || raw.trim() === ':::') return raw;
      if (!raw.trimStart().startsWith('::')) return clean(raw);
      const match = DIRECTIVE.exec(raw.trim());
      const rest = match?.[5];
      return rest ? `${raw.slice(0, raw.length - rest.length)}${clean(rest)}` : raw;
    })
    .join('\n');
}
