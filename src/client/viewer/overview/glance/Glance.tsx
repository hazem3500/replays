import { type ReactNode, useRef, useState } from 'react';

import { useElementSize } from '../../../hooks/use-element-size.ts';
import type { Playback } from '../../../player.ts';
import { Answer, ContextLine } from './Answer.tsx';
import type { GlanceSide } from './content.ts';
import { Details, type DetailsTab } from './Details.tsx';
import { heroHeight, type MeasuredRows, PINNED_METRICS, planFit, type RowHeights, rowsKey, tallestRows } from './fit.ts';
import { Hero } from './Hero.tsx';
import { type GlanceModel, glanceModel } from './model.ts';
import { Numbers } from './Numbers.tsx';
import { QuietLines } from './Quiet.tsx';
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

/** What the panel has room for, the headline strip and the quiet lines included. */
function fitOf(
  model: GlanceModel,
  sides: number,
  size: { width: number; height: number },
  context: boolean,
  measured: RowHeights | undefined,
  answer: number,
) {
  const live = model.rows.filter((row) => row.live).length;
  const counted = model.hero?.cells.some((cell) => cell.live?.from !== undefined) ?? false;
  const fit = planFit({
    width: size.width,
    height: size.height,
    sides,
    metrics: model.rows.length,
    live,
    steps: model.steps.length,
    context,
    hero: model.hero ? heroHeight(sides, counted) : 0,
    quiet: model.quiet.length,
    measured,
    answer,
  });
  return { fit, live };
}

/** The number rows' tallest measured heights for `key` (the panel width and its numbers), and where to report them. */
function useTallestRows(key: string) {
  const [measured, setMeasured] = useState<MeasuredRows | undefined>();
  return {
    rows: measured?.key === key ? measured.rows : undefined,
    onRows: (next: RowHeights) => setMeasured((seen) => tallestRows(seen, key, next)),
  };
}

/**
 * The Overview as something to watch: one page for one recording or a whole comparison that fits its panel without
 * scrolling. The answer is one line, the number it is about is drawn on one time axis, the other numbers count up
 * with each recording's own playhead, the step being played lights up, and everything that does not fit is one click
 * away with a line saying how much there is.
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
  const answer = useRef<HTMLElement>(null);
  const answerSize = useElementSize(answer);
  const [details, setDetails] = useState<{ tab: DetailsTab; context: boolean } | undefined>();
  const sides = recordings.map((recording) => recording.side);
  const model = glanceModel(sides, suiteSummary);
  const players = new Map(recordings.map((recording) => [recording.side.id, recording.player]));
  const compared = sides.length > 1;
  const first = sides[0]?.id ?? '';
  const hasContext = compared || model.context.shared.length > 0;
  const measured = useTallestRows(rowsKey(size.width, sides, model.rows));
  const { fit, live } = fitOf(model, sides.length, size, hasContext, measured.rows, answerSize.height);
  const owner = stepOwner(model);
  const open = (tab: DetailsTab, context = false) => setDetails({ tab, context });
  const whole = () => open(compared ? 'comparison' : first);
  const context = hasContext ? (
    <ContextLine context={model.context} sides={sides} onAll={() => open(compared ? 'context' : first, true)} />
  ) : null;
  const hidden = model.rows.length - fit.metrics;
  const quiet = <QuietLines rows={model.quiet} sides={sides.length} />;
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
      <Answer ref={answer} verdicts={model.verdicts} sides={sides} onDetails={whole} />
      {model.hero ? <Hero row={model.hero} sides={sides} players={players} /> : null}
      {fit.scrolls ? (
        <>
          <Numbers rows={model.rows.slice(0, pinned)} sides={sides} players={players} pinned />
          <Steps rows={model.steps} sides={sides} players={players} owner={owner} onAll={whole} />
          <Numbers rows={model.rows.slice(pinned)} sides={sides} players={players} />
          {quiet}
          {context}
        </>
      ) : (
        <>
          {fit.context ? context : null}
          <div className="gl-body">
            <div className="gl-numbers-box">
              <Numbers rows={model.rows.slice(0, fit.metrics)} sides={sides} players={players} onRows={measured.onRows} />
              {hidden > 0 ? (
                <button type="button" className="gl-link gl-more" onClick={whole} data-testid="glance-more-numbers">
                  {STRINGS.more(hidden)}
                </button>
              ) : null}
              {quiet}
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
