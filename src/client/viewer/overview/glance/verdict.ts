import type { OverviewResult } from '../../../../shared/overview.ts';
import type { GlanceSide, SideContent, SideVerdict } from './content.ts';
import { summaryVerdict } from '../summary-verdict.ts';

export interface GlanceVerdict extends SideVerdict {
  /** The recordings this answer is about; empty when it is the suite's own. */
  sides: string[];
}

/** The page's one answer, and every other result a reader must still see beside it. */
export interface GlanceVerdicts {
  lead: GlanceVerdict;
  /** Results of other recordings that are not the lead's: never a baseline's pass, always a fail or a partial. */
  others: GlanceVerdict[];
  /** Every recording's own result, for the details. */
  all: GlanceVerdict[];
}

const same = (a: SideVerdict, b: SideVerdict) => a.result === b.result && a.title === b.title;

/**
 * One answer for the comparison. With a declared baseline the answer is the other recording's (the change under
 * review); without one it is the recording on show. A summary's result stands in for a missing verdict, and only when
 * nobody wrote anything is the answer counted from the recordings themselves.
 * invariant: a fail or partial on any recording is in `lead` or `others`, whoever it belongs to.
 */
export function glanceVerdicts(
  sides: readonly GlanceSide[],
  contents: readonly SideContent[],
  suiteSummary: string | undefined,
): GlanceVerdicts {
  const written = contents.some((content) => content.verdict);
  const suite = summaryVerdict(suiteSummary);
  const own = sides.map((side, index): GlanceVerdict | undefined => {
    const content = contents[index];
    const verdict = content?.verdict ?? (written || suite ? undefined : content?.defaultVerdict);
    return verdict ? { ...verdict, sides: [side.id] } : undefined;
  });
  const candidates = sides.flatMap((side, index) => (own[index] ? [{ side, verdict: own[index] }] : []));
  const baselined = sides.some((side) => side.baseline);
  const eligible = baselined ? candidates.filter(({ side }) => !side.baseline) : candidates;
  const pool = eligible.length ? eligible : candidates;
  const picked = pool.find(({ side }) => side.focused) ?? pool[0];
  const unwritten: GlanceVerdict = suite
    ? { result: suite.result, title: suite.title, detail: suite.detail, source: 'summary', sides: [] }
    : { result: 'pass', title: '', source: 'facts', sides: [] };
  const lead: GlanceVerdict = picked
    ? {
        ...picked.verdict,
        sides: candidates.filter(({ verdict }) => same(verdict, picked.verdict)).map(({ side }) => side.id),
      }
    : unwritten;
  // why: a recording whose own facts show failures still gets its say when only someone else wrote a verdict.
  const unspoken = sides.flatMap((side, index): GlanceVerdict[] => {
    const fallback = contents[index]?.defaultVerdict;
    return !own[index] && fallback && fallback.result !== 'pass' ? [{ ...fallback, sides: [side.id] }] : [];
  });
  const rest = [...candidates.map(({ verdict }) => verdict), ...unspoken].filter((verdict) => !lead.sides.includes(verdict.sides[0] ?? ''));
  const others = rest.filter((verdict) => {
    const side = sides.find((item) => item.id === verdict.sides[0]);
    return verdict.result !== 'pass' || !side?.baseline;
  });
  const all = sides.flatMap((side, index): GlanceVerdict[] => {
    const verdict = own[index] ?? contents[index]?.defaultVerdict;
    return verdict ? [{ ...verdict, sides: [side.id] }] : [];
  });
  return { lead, others, all };
}

/** How many recordings ended each way, from every recording's own result. */
export function tallyResults(verdicts: readonly GlanceVerdict[]): Record<OverviewResult, number> {
  const tally: Record<OverviewResult, number> = { pass: 0, fail: 0, partial: 0 };
  for (const verdict of verdicts) tally[verdict.result] += 1;
  return tally;
}
