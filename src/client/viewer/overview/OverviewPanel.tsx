import { type RefObject, useRef } from 'react';

import { type OverviewSpec, type OverviewSpecV1, redactOverview } from '../../../shared/overview.ts';
import type { BlockSide } from '../../../shared/overview-v2.ts';
import { formatClock, type ReplayBundle } from '../../../shared/replay.ts';
import { useKeepInView } from '../../hooks/use-keep-in-view.ts';
import { usePlayer, usePlayhead } from '../../player.ts';
import { countAtOrBefore } from '../../timeline.ts';
import { useViewer } from '../context.ts';
import type { NetworkRow } from '../network/model.ts';
import { BlocksPanel } from './blocks/BlocksPanel.tsx';
import { Guide, type Seek } from './Guide.tsx';
import { ReviewSummary } from './ReviewSummary.tsx';
import { Scenarios } from './Scenarios.tsx';
import { Scorecard } from './Scorecard.tsx';
import { summaryVerdict } from './summary-verdict.ts';
import { Verdict } from './Verdict.tsx';
import { currentBeat, type OverviewData, type ResolvedBeat, type ResolvedBlock, resolveOverview, statTone } from './resolve.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the panel's styles load with the lazy inspector chunk, not with every page.
import './overview.css';

const STRINGS = {
  label: 'Overview',
  empty: 'This recording has no overview.',
  review: 'Review notes',
  run: 'Run notes',
  seek: (title: string, at: number) => `${title}, ${formatClock(at)}`,
};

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
        <li key={beat.id} className="ov-beat" data-current={index === current || undefined} data-future={index > current || undefined}>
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

function Group({
  group,
  steps,
  duration,
  scroller,
  seek,
}: {
  group: readonly ResolvedBlock[];
  steps: ReplayBundle['steps'];
  duration: number;
  scroller: RefObject<HTMLElement | null>;
  seek: Seek;
}) {
  const stats = group.filter((block) => block.type === 'stat');
  if (stats.length > 0)
    return (
      <dl className="ov-stats">
        {stats.map((block) => (
          <Stat key={block.id} block={block} />
        ))}
      </dl>
    );
  return group.map((block) => {
    if (block.type === 'beats') return <Beats key={block.id} beats={block.beats} duration={duration} scroller={scroller} seek={seek} />;
    if (block.type === 'note') return <Note key={block.id} block={block} />;
    if (block.type === 'scorecard') return <Scorecard key={block.id} block={block} />;
    if (block.type === 'guide') return <Guide key={block.id} block={block} steps={steps} seek={seek} />;
    if (block.type === 'scenarios') return <Scenarios key={block.id} block={block} />;
    return null;
  });
}

function LeadVerdict({ blocks, summaries }: { blocks: readonly ResolvedBlock[]; summaries: ReadonlyArray<string | undefined> }) {
  const authored = blocks.find((block) => block.type === 'verdict');
  if (authored) return <Verdict result={authored.result} title={authored.title} detail={authored.detail} />;
  const lifted = summaries.map(summaryVerdict).find(Boolean);
  return lifted ? <Verdict result={lifted.result} label={lifted.label} title={lifted.title} detail={lifted.detail} /> : null;
}

const isEmptyBlock = (block: ResolvedBlock) => block.type === 'beats' && block.beats.length === 0;

/**
 * One recording's guide, as its author's spec says: the verdict first, then the blocks in order (what changed, where
 * to look, per-scenario results, and the playhead-synced stats, beats and notes), then any markdown summary, folded.
 * A recording without a spec says so (compare columns show it for the side that has none).
 */
function LegacyOverview({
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
  spec?: OverviewSpecV1 | undefined;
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
  // why: a spec stored before guide filters were redacted must not show them, so the panel cleans what it draws.
  const resolved = authored ? resolveOverview(redactOverview(authored), data) : [];
  const groups = groupBlocks(resolved.filter((block) => block.type !== 'verdict'));
  const seek: Seek = (stepIndex, at) => {
    // why: only the focused recording's steps are the viewer's steps, so the others seek by time.
    if (focused && stepIndex !== undefined) goToStep(stepIndex);
    else player.seek(at);
  };
  const empty = !summary && !suiteSummary && resolved.every(isEmptyBlock);
  return (
    <div className="ov" ref={panel} aria-label={STRINGS.label} data-testid="overview-panel">
      <LeadVerdict blocks={resolved} summaries={[suiteSummary, summary]} />
      {groups.map((group) => (
        <Group key={group[0]?.id} group={group} steps={bundle.steps} duration={player.duration} scroller={panel} seek={seek} />
      ))}
      {suiteSummary ? <ReviewSummary summary={suiteSummary} heading={STRINGS.review} testId="overview-suite-summary" /> : null}
      {summary ? <ReviewSummary summary={summary} heading={STRINGS.run} testId="overview-run-summary" /> : null}
      {empty ? <p className="ov-empty">{STRINGS.empty}</p> : null}
    </div>
  );
}

/**
 * One recording's Overview. A v1 spec keeps its original guide; anything else (a v2 spec, a saved doc, or nothing at
 * all) is the editable blocks list, which falls back to a default built from the session's facts.
 */
export function OverviewForRecording(props: {
  bundle: ReplayBundle;
  rows: readonly NetworkRow[];
  summary?: string | undefined;
  suiteSummary?: string | undefined;
  spec?: OverviewSpec | undefined;
  focused: boolean;
  side?: BlockSide | undefined;
}) {
  const { bundle, rows, spec, focused, side } = props;
  if (spec?.version === 1) return <LegacyOverview {...props} spec={spec} />;
  const source = {
    steps: bundle.steps,
    console: bundle.console,
    performance: bundle.performance,
    requests: rows.map((row) => ({
      at: row.at,
      method: row.entry.method,
      url: row.entry.url,
      failed: row.failed,
      status: row.entry.status,
      duration: row.measured,
    })),
  };
  return <BlocksPanel bundle={bundle} source={source} spec={spec} focused={focused} side={side} />;
}
