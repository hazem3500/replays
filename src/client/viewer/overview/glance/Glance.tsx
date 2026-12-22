import { type ReactNode, useRef, useState } from 'react';

import { useElementSize } from '../../../hooks/use-element-size.ts';
import type { Playback } from '../../../player.ts';
import { Answer, ContextLine } from './Answer.tsx';
import type { GlanceSide } from './content.ts';
import { Details, type DetailsTab } from './Details.tsx';
import { PINNED_METRICS, planFit } from './fit.ts';
import { glanceModel } from './model.ts';
import { Numbers } from './Numbers.tsx';
import { Steps } from './Steps.tsx';
import { stepOwner } from './steps.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the panel's styles load with the lazy inspector chunk, not with every page.
import './glance.css';

const STRINGS = {
  label: 'Overview',
  comparing: (count: number) => `Overview of ${count} recordings`,
  more: (count: number) => (count === 1 ? '1 more number' : `${count} more numbers`),
};

/** One recording on the page: what the model reads, its own clock, and its whole overview for the details. */
export interface GlanceRecording {
  side: GlanceSide;
  player: Playback;
  /** The recording's full overview, for the details. */
  page: ReactNode;
  /** The same with its whole context list open. */
  contextPage: ReactNode;
}

/**
 * The Overview as something to watch: one page for one recording or a whole comparison that fits its panel without
 * scrolling. The answer is one line, the numbers count up with each recording's own playhead, the step being played
 * lights up, and everything that does not fit is one click away with a line saying how much there is.
 * invariant: nothing is cut off silently; a panel too small to fit scrolls instead (phones always do).
 */
export function OverviewGlance({
  recordings,
  suiteSummary,
}: {
  recordings: readonly GlanceRecording[];
  suiteSummary?: string | undefined;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useElementSize(box);
  const [details, setDetails] = useState<{ tab: DetailsTab; context: boolean } | undefined>();
  const sides = recordings.map((recording) => recording.side);
  const model = glanceModel(sides, suiteSummary);
  const players = new Map(recordings.map((recording) => [recording.side.id, recording.player]));
  const compared = sides.length > 1;
  const first = sides[0]?.id ?? '';
  const hasContext = compared || model.context.shared.length > 0;
  const live = model.metrics.filter((row) => row.live).length;
  const fit = planFit({
    width: size.width,
    height: size.height,
    sides: sides.length,
    metrics: model.metrics.length,
    live,
    steps: model.steps.length,
    context: hasContext,
  });
  const owner = stepOwner(model);
  const open = (tab: DetailsTab, context = false) => setDetails({ tab, context });
  const whole = () => open(compared ? 'comparison' : first);
  const context = hasContext ? (
    <ContextLine context={model.context} sides={sides} onAll={() => open(compared ? 'context' : first, true)} />
  ) : null;
  const hidden = model.metrics.length - fit.metrics;
  const pinned = fit.scrolls ? Math.min(live, PINNED_METRICS) : 0;
  return (
    <div
      ref={box}
      className="gl"
      aria-label={compared ? STRINGS.comparing(sides.length) : STRINGS.label}
      data-scrolls={fit.scrolls || undefined}
      data-columns={fit.columns}
      data-compared={compared || undefined}
      data-testid="overview-panel"
    >
      <Answer verdicts={model.verdicts} sides={sides} onDetails={whole} />
      {fit.scrolls ? (
        <>
          <Numbers rows={model.metrics.slice(0, pinned)} sides={sides} players={players} pinned />
          <Steps rows={model.steps} sides={sides} players={players} owner={owner} onAll={whole} />
          <Numbers rows={model.metrics.slice(pinned)} sides={sides} players={players} />
          {context}
        </>
      ) : (
        <>
          {fit.context ? context : null}
          <div className="gl-body">
            <div className="gl-numbers-box">
              <Numbers rows={model.metrics.slice(0, fit.metrics)} sides={sides} players={players} />
              {hidden > 0 ? (
                <button type="button" className="gl-link gl-more" onClick={whole} data-testid="glance-more-numbers">
                  {STRINGS.more(hidden)}
                </button>
              ) : null}
            </div>
            <Steps rows={model.steps} sides={sides} players={players} limit={fit.steps} owner={owner} onAll={whole} />
          </div>
        </>
      )}
      <Details
        model={model}
        players={players}
        pages={new Map(recordings.map((recording) => [recording.side.id, details?.context ? recording.contextPage : recording.page]))}
        suiteSummary={suiteSummary}
        tab={details?.tab}
        onTab={(tab) => setDetails(tab === undefined ? undefined : { tab, context: false })}
      />
    </div>
  );
}
