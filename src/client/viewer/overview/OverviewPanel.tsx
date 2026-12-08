import { type RefObject, useRef } from 'react';

import type { OverviewSpec } from '../../../shared/overview.ts';
import { formatClock, type ReplayBundle } from '../../../shared/replay.ts';
import { useKeepInView } from '../../hooks/use-keep-in-view.ts';
import { usePlayer, usePlayhead } from '../../player.ts';
import { countAtOrBefore } from '../../timeline.ts';
import { useViewer } from '../context.ts';
import type { NetworkRow } from '../network/model.ts';
import { ReviewSummary } from './ReviewSummary.tsx';
import { currentBeat, type OverviewData, type ResolvedBeat, type ResolvedBlock, resolveOverview, statTone } from './resolve.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the panel's styles load with the lazy inspector chunk, not with every page.
import './overview.css';

const STRINGS = {
  label: 'Overview',
  empty: 'This recording has no overview.',
  review: 'Review summary',
  run: 'This run',
  seek: (title: string, at: number) => `${title}, ${formatClock(at)}`,
};

type Seek = (stepIndex: number | undefined, at: number) => void;

function Stat({ block }: { block: Extract<ResolvedBlock, { type: 'stat' }> }) {
  const count = usePlayhead((time) => countAtOrBefore(block.ats, time));
  return (
    <div className="ov-stat" data-danger={statTone(block.good, count) === 'danger' || undefined}>
      <dt>{block.label}</dt>
      <dd>{count}</dd>
    </div>
  );
}

function Note({ block }: { block: Extract<ResolvedBlock, { type: 'note' }> }) {
  const shown = usePlayhead((time) => time >= block.from);
  return shown ? <p className="ov-note">{block.text}</p> : null;
}

function Beats({
  beats,
  duration,
  scroller,
  seek,
}: {
  beats: readonly ResolvedBeat[];
  duration: number;
  scroller: RefObject<HTMLElement | null>;
  seek: Seek;
}) {
  const current = usePlayhead((time) => currentBeat(beats, time, duration));
  useKeepInView(scroller, current);
  return (
    <ol className="ov-beats">
      {beats.map((beat, index) => (
        <li
          // oxlint-disable-next-line react/no-array-index-key -- why: beats can share a start time; position is the identity.
          key={index}
          className="ov-beat"
          data-current={index === current || undefined}
          data-future={index > current || undefined}
        >
          <button type="button" aria-label={STRINGS.seek(beat.title, beat.from)} onClick={() => seek(beat.step, beat.from)}>
            <time>{formatClock(beat.from)}</time>
            <span className="ov-body">
              <span className="ov-heading">{beat.title}</span>
              {beat.note ? <span className="ov-detail">{beat.note}</span> : null}
              {beat.chips.length ? (
                <span className="ov-chips">
                  {beat.chips.map((chip) => (
                    <span key={chip.text} className="ov-chip" data-tone={chip.tone}>
                      {chip.text}
                    </span>
                  ))}
                </span>
              ) : null}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Consecutive stats share one row; everything else stands alone, in the order the spec gives. */
function groupBlocks(blocks: readonly ResolvedBlock[]) {
  const groups: Array<ResolvedBlock[]> = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (block.type === 'stat' && last?.[0]?.type === 'stat') last.push(block);
    else groups.push([block]);
  }
  return groups;
}

/**
 * One recording's story, as its author's spec says: stats and notes follow the playhead, beats highlight the current one and seek on click.
 * A recording without a spec says so (compare columns show it for the side that has none).
 */
export function OverviewForRecording({
  bundle,
  rows,
  summary,
  suiteSummary,
  spec: authored,
  focused,
}: {
  bundle: ReplayBundle;
  rows: readonly NetworkRow[];
  summary?: string | undefined;
  suiteSummary?: string | undefined;
  spec?: OverviewSpec | undefined;
  focused: boolean;
}) {
  const player = usePlayer();
  const { goToStep } = useViewer();
  const panel = useRef<HTMLDivElement>(null);
  const data: OverviewData = {
    steps: bundle.steps,
    requests: rows.map((row) => ({
      at: row.at,
      method: row.entry.method,
      url: row.entry.url,
      failed: row.failed,
      status: row.entry.status,
    })),
    console: bundle.console,
  };
  const groups = groupBlocks(authored ? resolveOverview(authored, data) : []);
  const seek: Seek = (stepIndex, at) => {
    // why: only the focused recording's steps are the viewer's steps, so the others seek by time.
    if (focused && stepIndex !== undefined) goToStep(stepIndex);
    else player.seek(at);
  };
  const empty =
    !summary && !suiteSummary && groups.every((group) => group.every((block) => block.type === 'beats' && block.beats.length === 0));
  return (
    <div className="ov" ref={panel} aria-label={STRINGS.label} data-testid="overview-panel">
      {suiteSummary ? <ReviewSummary summary={suiteSummary} heading={STRINGS.review} testId="overview-suite-summary" /> : null}
      {summary ? <ReviewSummary summary={summary} heading={STRINGS.run} testId="overview-run-summary" /> : null}
      {groups.map((group, index) =>
        group[0]?.type === 'stat' ? (
          // oxlint-disable-next-line react/no-array-index-key -- why: blocks have no identity beyond their position.
          <dl key={index} className="ov-stats">
            {group.map((block, at) => (block.type === 'stat' ? <Stat key={at} block={block} /> : null))}
          </dl>
        ) : (
          group.map((block) =>
            block.type === 'beats' ? (
              // oxlint-disable-next-line react/no-array-index-key -- why: blocks have no identity beyond their position.
              <Beats key={index} beats={block.beats} duration={player.duration} scroller={panel} seek={seek} />
            ) : block.type === 'note' ? (
              // oxlint-disable-next-line react/no-array-index-key -- why: blocks have no identity beyond their position.
              <Note key={index} block={block} />
            ) : null,
          )
        ),
      )}
      {empty ? <p className="ov-empty">{STRINGS.empty}</p> : null}
    </div>
  );
}
