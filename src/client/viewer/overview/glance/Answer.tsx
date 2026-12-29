import type { Ref } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import type { OverviewResult } from '../../../../shared/overview.ts';
import { Identity } from '../../../compare/Identity.tsx';
import { comparisonAnswer, everyonePasses } from './comparison.ts';
import type { GlanceSide } from './content.ts';
import { type GlanceContext, shortValues } from './context.ts';
import type { GlanceVerdict, GlanceVerdicts } from './verdict.ts';

const RESULT_NAMES: Readonly<Record<OverviewResult | 'mixed', string>> = {
  pass: 'Pass',
  fail: 'Fail',
  partial: 'Partial',
  mixed: 'Mixed',
};

const STRINGS = {
  label: 'Result',
  details: 'Details',
  detailsHint: 'The full overview: every number, step and note',
  context: 'Context',
  allContext: 'All context',
  differs: (count: number) => (count === 1 ? '1 difference' : `${count} differences`),
  same: 'Same context on every recording',
  none: 'none',
  counted: 'Counted from the recording, nobody wrote this result',
};

/** From this many recordings on, a result per recording no longer fits the row at a readable width; the headline counts them instead. */
const SUMMARISED_FROM = 4;

/** One recording's result in words: what it counted when nobody wrote a failing one, else Pass, Fail or Partial. */
const resultText = (verdict: GlanceVerdict) =>
  verdict.result !== 'pass' && verdict.source === 'facts' ? verdict.title : RESULT_NAMES[verdict.result];

const namesOf = (verdict: GlanceVerdict, sides: readonly GlanceSide[]) => sides.filter((side) => verdict.sides.includes(side.id));

/** Every recording and its own result, one per line, for a hover and for screen readers. */
const resultLines = (verdicts: readonly GlanceVerdict[], sides: readonly GlanceSide[]) =>
  verdicts.flatMap((verdict) => {
    const side = namesOf(verdict, sides)[0];
    return side ? [`${side.name}: ${resultText(verdict)}`] : [];
  });

/** Everything the headline says and carries: counted across all recordings when they differ, else the one on show. */
function headlineOf(verdicts: GlanceVerdicts, sides: readonly GlanceSide[], named: boolean) {
  const { lead } = verdicts;
  if (named && sides.length >= SUMMARISED_FROM) {
    const counted = comparisonAnswer(verdicts.all, sides);
    const lines = resultLines(verdicts.all, sides);
    return { ...counted, hover: lines.join('\n'), spoken: `. ${lines.join('. ')}` };
  }
  const title = sides.length >= SUMMARISED_FROM && !named ? everyonePasses(lead, sides.length) : lead.title;
  return { result: lead.result, title, hover: [lead.title, lead.detail].filter(Boolean).join('\n'), spoken: '' };
}

function OtherResult({ verdict, sides }: { verdict: GlanceVerdict; sides: readonly GlanceSide[] }) {
  const side = namesOf(verdict, sides)[0];
  return (
    <span
      className="gl-other"
      data-tone={verdict.result}
      title={side ? `${side.name}: ${verdict.title}` : verdict.title}
      data-testid="glance-other-result"
    >
      {side?.colour ? <Identity tile={{ name: side.name, colour: side.colour }} /> : null}
      {/* why: a result nobody wrote is said as the counted fact it is, not as a second verdict. */}
      <span className="gl-other-result">{resultText(verdict)}</span>
    </span>
  );
}

/**
 * The answer: the result, whose it is when the recordings disagree, and what is wrong elsewhere beside it, so nothing
 * bad hides behind a pass. Up to three recordings each keep a pill; more are counted in the headline itself, because
 * nine pills cannot stay readable in one row and one recording's verdict cannot stand for nine. The row wraps instead
 * of cutting anything, the headline included. The second line of a verdict is in the details.
 */
export function Answer({
  verdicts,
  sides,
  onDetails,
  ref,
}: {
  verdicts: GlanceVerdicts;
  sides: readonly GlanceSide[];
  onDetails: () => void;
  ref?: Ref<HTMLElement>;
}) {
  const { lead, others } = verdicts;
  const owners = namesOf(lead, sides);
  const named = sides.length > 1 && owners.length > 0 && owners.length < sides.length;
  const summarised = named && sides.length >= SUMMARISED_FROM;
  const headline = headlineOf(verdicts, sides, named);
  return (
    <header ref={ref} className="gl-answer" data-tone={headline.result} aria-label={STRINGS.label} data-testid="overview-verdict">
      <span className="gl-pill">{RESULT_NAMES[headline.result]}</span>
      {named && !summarised
        ? owners.map((side) => (side.colour ? <Identity key={side.id} tile={{ name: side.name, colour: side.colour }} /> : null))
        : null}
      <h2 className="gl-title" title={headline.hover}>
        {headline.title}
        {headline.spoken ? <span className="sr-only">{headline.spoken}</span> : null}
      </h2>
      {lead.source === 'facts' ? <span className="gl-counted" title={STRINGS.counted} /> : null}
      {summarised ? null : others.map((verdict) => <OtherResult key={verdict.sides.join(' ')} verdict={verdict} sides={sides} />)}
      <button type="button" className="gl-button" title={STRINGS.detailsHint} onClick={onDetails} data-testid="glance-details">
        {STRINGS.details}
        <AnimatedIcon name="maximize" size={13} />
      </button>
    </header>
  );
}

/**
 * Context in one line. Compared, only what tells the recordings apart, each value under its recording's colour;
 * alone, the headline facts. Everything else is one click away, and the button says so.
 */
export function ContextLine({ context, sides, onAll }: { context: GlanceContext; sides: readonly GlanceSide[]; onAll: () => void }) {
  const compared = sides.length > 1;
  return (
    <section className="gl-context" aria-label={STRINGS.context} data-testid="overview-context">
      {compared ? (
        <span className="gl-context-count">{context.differing.length ? STRINGS.differs(context.differing.length) : STRINGS.same}</span>
      ) : null}
      <dl className="gl-facts">
        {compared
          ? context.differing.map((fact) => {
              const short = shortValues(fact.values);
              return (
                <div key={fact.key} className="gl-fact" data-testid="overview-context-fact" data-key={fact.key}>
                  <dt>{fact.label}</dt>
                  {sides.map((side, index) => (
                    <dd
                      key={side.id}
                      data-tile={side.colour}
                      data-mono={fact.mono ? true : undefined}
                      data-absent={fact.values[index] === undefined || undefined}
                      title={short[index] === fact.values[index] ? undefined : fact.values[index]}
                    >
                      <span className="ct-swatch" aria-hidden="true" />
                      <span className="sr-only">{side.name}: </span>
                      {short[index] ?? STRINGS.none}
                    </dd>
                  ))}
                </div>
              );
            })
          : context.shared.map((fact) => (
              <div key={fact.key} className="gl-fact" data-testid="overview-context-fact" data-key={fact.key}>
                <dt>{fact.label}</dt>
                <dd data-mono={fact.mono ? true : undefined}>{fact.value}</dd>
              </div>
            ))}
      </dl>
      <button type="button" className="gl-link" onClick={onAll}>
        {STRINGS.allContext}
      </button>
    </section>
  );
}
