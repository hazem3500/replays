import { ArrowRightIcon } from 'lucide-react';
import { useId } from 'react';

import type { OverviewGuide, OverviewGuideStep } from '../../../shared/overview.ts';
import type { ReplayStep } from '../../../shared/replay.ts';
import { currentTab } from '../../../shared/views.ts';
import { useApplyFilters } from '../carried-filters.ts';
import { isInspectorTab, useViewer } from '../context.ts';
import { guideFilters, guideWhere } from './guide-step.ts';

export type Seek = (stepIndex: number | undefined, at: number) => void;

const stepTime = (step: OverviewGuideStep, steps: readonly ReplayStep[]) =>
  step.at ?? (step.step === undefined ? undefined : steps[step.step]?.at);

/** What to look at, in order: each step opens its tab with its filter set and moves the playhead to its moment. */
export function Guide({ block, steps, seek }: { block: OverviewGuide; steps: readonly ReplayStep[]; seek: Seek }) {
  const id = useId();
  const { setTab } = useViewer();
  const applyFilters = useApplyFilters();
  const go = (step: OverviewGuideStep, at: number | undefined) => {
    applyFilters(guideFilters(step));
    if (at !== undefined) seek(step.step, at);
    const tab = step.tab && currentTab(step.tab);
    if (isInspectorTab(tab)) setTab(tab);
  };
  return (
    <section className="ov-card" aria-labelledby={id} data-testid="overview-guide">
      <h3 id={id} className="ov-card-title">
        {block.title ?? 'Where to look'}
      </h3>
      <ol className="ov-guide">
        {block.steps.map((step) => {
          const at = stepTime(step, steps);
          return (
            <li key={step.title}>
              <button type="button" onClick={() => go(step, at)}>
                <span className="ov-guide-body">
                  <span className="ov-heading">{step.title}</span>
                  {step.detail ? <span className="ov-detail">{step.detail}</span> : null}
                  <span className="ov-guide-where">{guideWhere(step, at)}</span>
                </span>
                <ArrowRightIcon className="ov-guide-go" aria-hidden size={14} />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
