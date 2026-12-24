import { type GlanceSide, sideContent, type SideContent } from './content.ts';
import { type GlanceContext, glanceContext } from './context.ts';
import { panelNumbers, type QuietRow } from './hero.ts';
import { glanceMetrics, type MetricRow } from './metrics.ts';
import { glanceSteps, type StepRow } from './steps.ts';
import { type GlanceVerdicts, glanceVerdicts } from './verdict.ts';

/** Everything the Overview shows for one recording or one comparison, already merged and in the order it earns space. */
export interface GlanceModel {
  sides: readonly GlanceSide[];
  contents: readonly SideContent[];
  verdicts: GlanceVerdicts;
  /** Every number, for the details. */
  metrics: MetricRow[];
  /** The counted number the verdict is about, drawn on its own. */
  hero?: MetricRow | undefined;
  /** Failure counts that are the same on every recording: one quiet line each. */
  quiet: QuietRow[];
  /** The numbers the panel lists under the hero: no hero, nothing that repeats it, no background failures. */
  rows: MetricRow[];
  steps: StepRow[];
  context: GlanceContext;
  /** Written notes, each with the recording whose author wrote it. */
  notes: Array<{ side: string; text: string }>;
}

/**
 * The page's content from each recording's own spec (either format, or none), with no comparison spec needed:
 * one answer, the numbers merged by label, the steps merged by exact match, and the context split by what differs.
 */
export function glanceModel(sides: readonly GlanceSide[], suiteSummary?: string): GlanceModel {
  const contents = sides.map(sideContent);
  const metrics = glanceMetrics(sides, contents);
  const verdicts = glanceVerdicts(sides, contents, suiteSummary);
  return {
    sides,
    contents,
    verdicts,
    metrics,
    ...panelNumbers(metrics, verdicts.lead.sides),
    steps: glanceSteps(sides, contents),
    context: glanceContext(sides),
    notes: contents.flatMap((content, index) => content.notes.map((text) => ({ side: sides[index]?.id ?? '', text }))),
  };
}
