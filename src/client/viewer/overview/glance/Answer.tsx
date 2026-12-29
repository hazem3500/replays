import { AnimatedIcon } from '@/components/animated-icon.tsx';
import type { OverviewResult } from '../../../../shared/overview.ts';
import { Identity } from '../../../compare/Identity.tsx';
import type { GlanceSide } from './content.ts';
import { type GlanceContext, shortValues } from './context.ts';
import type { GlanceVerdict, GlanceVerdicts } from './verdict.ts';

const RESULT_NAMES: Readonly<Record<OverviewResult, string>> = {
  pass: 'Pass',
  fail: 'Fail',
  partial: 'Partial',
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

const namesOf = (verdict: GlanceVerdict, sides: readonly GlanceSide[]) => sides.filter((side) => verdict.sides.includes(side.id));

/**
 * The answer in one line: the result, whose it is when the recordings disagree, and every other recording's failed or
 * partial result beside it, so nothing bad hides behind a pass. The second line of a verdict is in the details.
 */
export function Answer({ verdicts, sides, onDetails }: { verdicts: GlanceVerdicts; sides: readonly GlanceSide[]; onDetails: () => void }) {
  const { lead, others } = verdicts;
  const owners = namesOf(lead, sides);
  const named = sides.length > 1 && owners.length > 0 && owners.length < sides.length;
  return (
    <header className="gl-answer" data-tone={lead.result} aria-label={STRINGS.label} data-testid="overview-verdict">
      <span className="gl-pill">{RESULT_NAMES[lead.result]}</span>
      {named
        ? owners.map((side) => (side.colour ? <Identity key={side.id} tile={{ name: side.name, colour: side.colour }} /> : null))
        : null}
      <h2 className="gl-title" title={[lead.title, lead.detail].filter(Boolean).join('\n')}>
        {lead.title}
      </h2>
      {lead.source === 'facts' ? <span className="gl-counted" title={STRINGS.counted} /> : null}
      {others.map((verdict) => {
        const side = namesOf(verdict, sides)[0];
        return (
          <span
            key={verdict.sides.join(' ')}
            className="gl-other"
            data-tone={verdict.result}
            title={side ? `${side.name}: ${verdict.title}` : verdict.title}
            data-testid="glance-other-result"
          >
            {side?.colour ? <Identity tile={{ name: side.name, colour: side.colour }} /> : null}
            {/* why: a result nobody wrote is said as the counted fact it is, not as a second verdict. */}
            <span className="gl-other-result">{verdict.source === 'facts' ? verdict.title : RESULT_NAMES[verdict.result]}</span>
          </span>
        );
      })}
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
