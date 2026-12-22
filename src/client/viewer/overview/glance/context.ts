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
