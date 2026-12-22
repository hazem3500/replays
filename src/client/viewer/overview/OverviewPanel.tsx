import { type ReactNode, type RefObject, useRef } from 'react';

import { type OverviewLayoutSpec, type OverviewSpec, type OverviewSpecV1, redactOverview } from '../../../shared/overview.ts';
import { formatClock, type ReplayBundle } from '../../../shared/replay.ts';
import { useKeepInView } from '../../hooks/use-keep-in-view.ts';
import { IDLE_OVERVIEW_DOC, type OverviewDoc, previewsDefaultOverview } from '../../hooks/use-overview-doc.ts';
import { usePlayer, usePlayhead } from '../../player.ts';
import { countAtOrBefore } from '../../timeline.ts';
import { useViewer } from '../context.ts';
import { useContextSchema } from '../context-schema.ts';
import { usePluginContextSections } from '../../plugins/PluginSlots.tsx';
import { ContextStrip } from './ContextStrip.tsx';
import type { NetworkRow } from '../network/model.ts';
import { Guide, type Seek } from './Guide.tsx';
import { ReviewSummary } from './ReviewSummary.tsx';
import { Scenarios } from './Scenarios.tsx';
import { Scorecard } from './Scorecard.tsx';
import { summaryVerdict } from './summary-verdict.ts';
import { Verdict } from './Verdict.tsx';
import { LayoutOverview, LayoutSkeleton } from './layout/LayoutOverview.tsx';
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

/** A recording's rows as the overview's matchers and series read them. */
export const overviewData = (bundle: ReplayBundle, rows: readonly NetworkRow[]): OverviewData => ({
  steps: bundle.steps,
  requests: rows.map((row) => ({
    id: row.id,
    at: row.at,
    method: row.entry.method,
    url: row.entry.url,
    failed: row.failed,
    status: row.entry.status,
  })),
  console: bundle.console,
});

const DEFAULT_LAYOUT: OverviewLayoutSpec = { version: 2, layout: 'review', slots: {} };

/**
 * One recording's guide, as its author's spec says: the verdict first, then the blocks in order (what changed, where
 * to look, per-scenario results, and the playhead-synced stats, beats and notes), then any markdown summary, folded.
 * A recording without a spec shows the defaults (compare columns show the empty note for a side that has none).
 */
function OverviewV1({
  bundle,
  rows,
  summary,
  suiteSummary,
  spec: authored,
  focused,
  context,
}: {
  bundle: ReplayBundle;
  rows: readonly NetworkRow[];
  summary?: string | undefined;
  suiteSummary?: string | undefined;
  spec?: OverviewSpecV1 | undefined;
  focused: boolean;
  /** The fixed context strip, drawn above the author's content. */
  context?: ReactNode;
}) {
  const player = usePlayer();
  const { goToStep } = useViewer();
  const panel = useRef<HTMLDivElement>(null);
  const data = overviewData(bundle, rows);
  // why: a spec stored before guide filters were redacted must not show them, so the panel cleans what it draws.
  const clean = authored ? redactOverview(authored) : undefined;
  const resolved = clean?.version === 1 ? resolveOverview(clean, data) : [];
  const groups = groupBlocks(resolved.filter((block) => block.type !== 'verdict'));
  const seek: Seek = (stepIndex, at) => {
    // why: only the focused recording's steps are the viewer's steps, so the others seek by time.
    if (focused && stepIndex !== undefined) goToStep(stepIndex);
    else player.seek(at);
  };
  const empty = !summary && !suiteSummary && resolved.every(isEmptyBlock);
  return (
    <div className="ov" ref={panel} aria-label={STRINGS.label} data-testid="overview-panel">
      {context}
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

function RunSummary({ suiteSummary, summary }: { suiteSummary: string | undefined; summary: string | undefined }) {
  const text = suiteSummary || summary;
  if (!text) return null;
  return <ReviewSummary summary={text} heading={suiteSummary ? STRINGS.review : STRINGS.run} testId="overview-run-summary" />;
}

/**
 * The overview for one recording. The focused one reads the replay's living overview document (agents, the CLI and
 * people write it while the page is open), which wins over the spec the bundle shipped with; `?overview=default` shows
 * the layout with every slot on its default. A version 1 spec keeps rendering exactly as before.
 */
export function OverviewForRecording(props: {
  bundle: ReplayBundle;
  rows: readonly NetworkRow[];
  summary?: string | undefined;
  suiteSummary?: string | undefined;
  spec?: OverviewSpec | undefined;
  focused: boolean;
  /** The focused recording's living overview, read once by the viewer; other columns have none. */
  doc?: OverviewDoc | undefined;
  /** The other compared recordings' contexts, so the strip can mark what differs. */
  peerContexts?: ReadonlyArray<Pick<ReplayBundle, 'meta' | 'context'>>;
  /** The whole context list starts open (the reader asked for all of it). */
  contextOpen?: boolean | undefined;
}) {
  const { bundle, rows, spec: authored, focused, peerContexts, suiteSummary, summary } = props;
  const doc = props.doc ?? IDLE_OVERVIEW_DOC;
  const contextSchema = useContextSchema();
  const contextSections = usePluginContextSections();
  const preview = previewsDefaultOverview();
  // why: a read that settled without a document falls back to what the author shipped, or the defaults, never a skeleton.
  const spec = preview ? DEFAULT_LAYOUT : (doc.spec ?? authored ?? (doc.failed ? DEFAULT_LAYOUT : undefined));
  if (focused && !preview && doc.loading && authored?.version !== 1) return <LayoutSkeleton />;
  const context = (
    <ContextStrip
      bundle={bundle}
      peers={peerContexts ?? []}
      schema={contextSchema}
      sections={contextSections}
      defaultOpen={props.contextOpen}
    />
  );
  if (spec?.version !== 2)
    return (
      <OverviewV1
        bundle={bundle}
        rows={rows}
        focused={focused}
        spec={spec}
        context={context}
        summary={summary}
        suiteSummary={suiteSummary}
      />
    );
  return (
    <LayoutOverview
      bundle={bundle}
      context={context}
      data={overviewData(bundle, rows)}
      spec={spec}
      doc={doc}
      focused={focused}
      readOnly={preview}
      footer={<RunSummary suiteSummary={suiteSummary} summary={summary} />}
    />
  );
}
