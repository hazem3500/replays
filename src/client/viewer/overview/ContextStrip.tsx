import { type ReactNode, useId, useState } from 'react';

import type { FieldSchema } from '../../config.ts';
import type { ReplayBundle } from '../../../shared/replay.ts';
import { ContextPanel } from '../ContextPanel.tsx';
import { type ContextFact, contextFacts, differingKeys } from './context-facts.ts';

const STRINGS = {
  label: 'Context',
  none: 'No context captured',
  more: 'All context',
  less: 'Hide context',
  differs: 'differs from the compared recording',
};

/**
 * The recording's context at a glance, at the top of its Overview: app, environment, build and test as quiet
 * label-value pairs, wrapping so a phone never scrolls sideways. In a compare, a value that differs from any
 * other column carries a dot and a tint. "All context" opens the whole property list in place.
 */
export function ContextStrip({
  bundle,
  peers,
  schema,
  sections,
  defaultOpen = false,
}: {
  bundle: Pick<ReplayBundle, 'meta' | 'context'>;
  /** The other compared recordings; empty outside a compare. */
  peers: ReadonlyArray<Pick<ReplayBundle, 'meta' | 'context'>>;
  schema?: FieldSchema | undefined;
  sections?: ReactNode;
  defaultOpen?: boolean | undefined;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panel = useId();
  const facts = contextFacts(bundle);
  const differing = differingKeys(facts, peers.map(contextFacts));
  return (
    <section className="ov-ctx" aria-label={STRINGS.label} data-testid="overview-context">
      <dl className="ov-ctx-facts">
        {facts.map((fact) => (
          <Fact key={fact.key} fact={fact} differs={differing.has(fact.key)} />
        ))}
      </dl>
      {bundle.context ? null : <p className="ov-ctx-none">{STRINGS.none}</p>}
      {bundle.context || sections ? (
        <button type="button" className="ov-ctx-toggle" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(!open)}>
          {open ? STRINGS.less : STRINGS.more}
        </button>
      ) : null}
      {open ? (
        <div id={panel} className="ov-ctx-full">
          <ContextPanel bundle={bundle} schema={schema} sections={sections} />
        </div>
      ) : null}
    </section>
  );
}

function Fact({ fact, differs }: { fact: ContextFact; differs: boolean }) {
  return (
    <div className="ov-ctx-fact" data-differs={differs || undefined} data-testid="overview-context-fact" data-key={fact.key}>
      <dt>{fact.label}</dt>
      <dd data-mono={fact.mono}>
        {fact.value}
        {differs ? <span className="ov-ctx-dot" role="img" aria-label={STRINGS.differs} title={STRINGS.differs} /> : null}
      </dd>
    </div>
  );
}
