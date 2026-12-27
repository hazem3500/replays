import type { ContextFact } from '../context-facts.ts';
import type { GlanceSide } from './content.ts';

/** One fact whose value is not the same in every compared recording; `values` follows the recordings' order. */
export interface ContextDifference {
  key: string;
  label: string;
  mono?: boolean | undefined;
  values: Array<string | undefined>;
}

export interface GlanceContext {
  /** Said once: every recording that carries context agrees on these. */
  shared: ContextFact[];
  differing: ContextDifference[];
}

/**
 * The recordings' headline facts, split into what they share and what tells them apart. A fact one recording lacks
 * counts as different; a single recording has nothing to differ from, so all of its facts are shared.
 */
export function glanceContext(sides: readonly GlanceSide[]): GlanceContext {
  const order: ContextFact[] = [];
  for (const side of sides) for (const fact of side.facts) if (!order.some((known) => known.key === fact.key)) order.push(fact);
  const shared: ContextFact[] = [];
  const differing: ContextDifference[] = [];
  for (const fact of order) {
    const values = sides.map((side) => side.facts.find((own) => own.key === fact.key)?.value);
    if (values.every((value) => value === values[0])) shared.push(fact);
    else differing.push({ key: fact.key, label: fact.label, mono: fact.mono, values });
  }
  return { shared, differing };
}

/** The longest value the context line shows whole, in characters; it matches the line's `max-width` in glance.css. */
export const SHORT_VALUE = 28;

function sharedStart(values: readonly string[]) {
  const [first = '', ...rest] = values;
  let length = 0;
  while (length < first.length && rest.every((value) => value[length] === first[length])) length += 1;
  return length;
}

/**
 * Each differing value cut to `max` characters in the middle, never at the end, keeping the part that tells it apart
 * from the others: two page addresses that share a long host still show where they differ. Values that fit are kept.
 */
export function shortValues(values: ReadonlyArray<string | undefined>, max = SHORT_VALUE): Array<string | undefined> {
  const from = sharedStart(values.filter((value) => value !== undefined));
  const keep = max - 1;
  return values.map((value) => {
    if (value === undefined || value.length <= max) return value;
    const half = Math.ceil(keep / 2);
    if (from <= half) return `${value.slice(0, half)}…${value.slice(value.length - (keep - half))}`;
    const head = 6;
    const room = max - head - 1;
    const at = Math.max(head, Math.min(from - 4, value.length - room));
    const rest = value.slice(at);
    return `${value.slice(0, head)}…${rest.length <= room ? rest : `${rest.slice(0, room - 1)}…`}`;
  });
}
