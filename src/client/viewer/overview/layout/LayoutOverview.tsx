import { useState, type ReactNode } from 'react';

import type { LayoutCard, OverviewAnchor, OverviewLayoutName, OverviewLayoutSpec } from '../../../../shared/overview.ts';
import type { ReplayBundle } from '../../../../shared/replay.ts';
import type { OverviewDoc } from '../../../hooks/use-overview-doc.ts';
import { usePlayer } from '../../../player.ts';
import { useApplyFilters } from '../../carried-filters.ts';
import { useViewer } from '../../context.ts';
import { guideFilters } from '../guide-step.ts';
import type { OverviewData } from '../resolve.ts';
import { DataBlock, Scope, Stats } from './Data.tsx';
import { anchorTime, resolveLayout, type ResolvedLayout as Resolved } from './defaults.ts';
import { SourceLabel } from './SlotEdit.tsx';
import { HeroSlot, LookHereSlot, VerdictSlot } from './Slots.tsx';
import { TimelineSlot } from './Timeline.tsx';
import type { LayoutData } from './series.ts';
import { LayoutContext, type LayoutContextValue } from './when.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: layout styles load with the lazy inspector chunk, like overview.css.
import './layout.css';

const STRINGS = {
  label: 'Overview',
  layouts: 'Layout',
  names: { review: 'Review', story: 'Story' } satisfies Record<OverviewLayoutName, string>,
  readOnly: 'Previewing the defaults. Nothing here is saved.',
  loading: 'Loading the overview',
};

type Doc = OverviewDoc;

function LayoutSwitch({ value, onChange }: { value: OverviewLayoutName; onChange: (name: OverviewLayoutName) => void }) {
  return (
    <div className="lo-switch" role="group" aria-label={STRINGS.layouts}>
      {(['review', 'story'] as const).map((name) => (
        <button key={name} type="button" aria-pressed={value === name} onClick={() => onChange(name)}>
          {STRINGS.names[name]}
        </button>
      ))}
    </div>
  );
}

/** The page's shape while the living overview loads: the same boxes the review layout fills, so nothing moves after. */
export function LayoutSkeleton() {
  return (
    <div className="ov lo" aria-busy="true" aria-label={STRINGS.loading} data-testid="overview-panel">
      <div className="lo-skel" data-size="verdict" />
      <div className="lo-skel" data-size="context" />
      <div className="lo-now">
        <div className="lo-skel" data-size="hero" />
        <div className="lo-skel" data-size="side" />
      </div>
      <div className="lo-pair">
        <div className="lo-skel" data-size="list" />
        <div className="lo-skel" data-size="list" />
      </div>
    </div>
  );
}

function ReviewBody({ resolved }: { resolved: Resolved }) {
  const charts = resolved.data.filter((block) => block.kind === 'chart');
  const tracks = resolved.data.filter((block) => block.kind === 'tracks');
  // why: the first chart and the first tracks share one axis and one playhead; anything else is quieter, further down.
  const rest = [...charts.slice(1), ...tracks.slice(1)];
  const scoped = Boolean(charts[0] || tracks[0]);
  return (
    <>
      <div className="lo-now" data-solo={scoped ? undefined : ''}>
        <HeroSlot hero={resolved.hero} moments={resolved.timeline.moments} />
        {scoped ? (
          <div className="lo-instrument">
            <Scope chart={charts[0]} tracks={tracks[0]} />
            <SourceLabel slot="data" id={resolved.data[0]?.id ?? 'data'} />
          </div>
        ) : null}
      </div>
      <div className="lo-pair">
        <LookHereSlot cards={resolved.lookHere} />
        <TimelineSlot id={resolved.timeline.id} moments={resolved.timeline.moments} preview />
      </div>
      {rest.length ? (
        <div className="lo-charts">
          {rest.map((block) => (
            <DataBlock key={block.id} block={block} />
          ))}
        </div>
      ) : null}
    </>
  );
}

function StoryBody({ resolved }: { resolved: Resolved }) {
  return (
    <>
      <div className="lo-now" data-story>
        <HeroSlot hero={resolved.hero} moments={resolved.timeline.moments} />
        <TimelineSlot id={resolved.timeline.id} moments={resolved.timeline.moments} />
      </div>
      <LookHereSlot cards={resolved.lookHere} />
    </>
  );
}

/** What every slot reads: the data, the sources, and the seek, open, edit and note actions for this column. */
function useLayoutValue({
  bundle,
  data,
  resolved,
  doc,
  focused,
  editable,
}: {
  bundle: ReplayBundle;
  data: LayoutData;
  resolved: Resolved;
  doc: Doc;
  focused: boolean;
  editable: boolean;
}): LayoutContextValue {
  const player = usePlayer();
  const { goToStep, setTab, setExpandedRequest, notify } = useViewer();
  const applyFilters = useApplyFilters();
  const seek = (anchor: OverviewAnchor) => {
    // why: only the focused recording's steps are the viewer's steps, so other columns seek by time.
    if (focused && anchor.step !== undefined && anchor.at === undefined) goToStep(anchor.step);
    else player.seek(anchorTime(anchor, data.steps));
  };
  return {
    data,
    duration: player.duration,
    // invariant: a single recording and the focused column count as `left`; `when.side` reads this, never the DOM.
    side: focused ? 'left' : 'right',
    source: bundle.events.length ? bundle : undefined,
    sources: resolved.sources,
    pinned: resolved.pinned,
    editable,
    seek,
    open: (card: LayoutCard) => {
      applyFilters(guideFilters(card));
      if (card.at !== undefined || card.step !== undefined) seek(card);
      // why: the context tab is gone; a card that pointed at it lands on the overview instead.
      setTab(card.tab === 'context' ? 'overview' : card.tab);
    },
    openFailure: (failure) => {
      applyFilters(guideFilters({ title: failure.what, tab: failure.tab, filter: failure.tab === 'network' ? 'failed' : 'error' }));
      player.seek(failure.at);
      setTab(failure.tab);
      const id = failure.requestId;
      // why: row ids are the focused recording's; another column only seeks and opens the tab.
      if (!focused || !id) return;
      setExpandedRequest(id);
      requestAnimationFrame(() => document.querySelector(`[data-request-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }));
    },
    edit: async (block, set) => {
      const result = await doc.patch(block, set);
      return result.ok ? undefined : result.message;
    },
    note: async (text) => {
      const result = await doc.note(Math.round(player.getTime()), text);
      if (result.ok) notify('Note added');
      return result.ok ? undefined : result.message;
    },
  };
}

/**
 * Overview version 2: one of two designed layouts with five named slots. The author fills slots with data; every empty
 * slot shows a default built from the session's facts, labelled as such. A person can switch the layout and rewrite a
 * slot's text, and nothing else: hierarchy, spacing and colour stay the viewer's.
 */
export function LayoutOverview({
  bundle,
  data: base,
  spec,
  doc,
  focused,
  readOnly,
  context,
  footer,
}: {
  bundle: ReplayBundle;
  data: OverviewData;
  spec: OverviewLayoutSpec;
  doc: Doc;
  focused: boolean;
  readOnly: boolean;
  /** The fixed context strip: viewer chrome under the verdict card, never something an author fills. */
  context?: ReactNode;
  footer?: ReactNode;
}) {
  const player = usePlayer();
  const { notify } = useViewer();
  // invariant: a pick holds only while the stored spec (this replay's, at this revision) is the one it was made against; any later revision (our own write
  // landing, or someone else's) ends it, so the stored layout always wins.
  const [picked, setPicked] = useState<{ name: OverviewLayoutName; revision: number; replay: string }>();
  const revision = spec.revision ?? 0;
  const data = { ...base, performance: bundle.performance };
  const resolved = resolveLayout(spec, data, player.duration);
  const layout = picked?.replay === bundle.meta.id && picked.revision === revision ? picked.name : resolved.layout;
  const editable = focused && !readOnly;
  const counters = resolved.data.filter((block) => block.kind === 'counter');
  const value = useLayoutValue({ bundle, data, resolved, doc, focused, editable });
  const choose = async (name: OverviewLayoutName) => {
    setPicked({ name, revision, replay: bundle.meta.id });
    if (!editable) return;
    const result = await doc.layout(name, spec);
    if (result.ok) return;
    setPicked(undefined);
    notify(result.message);
  };
  return (
    <LayoutContext value={value}>
      <div className="ov lo" data-layout={layout} aria-label={STRINGS.label} data-testid="overview-panel">
        <div className="lo-top">
          <VerdictSlot verdict={resolved.verdict} failure={resolved.failure} />
          <LayoutSwitch value={layout} onChange={(name) => void choose(name)} />
          <Stats id={resolved.changes.id} metrics={resolved.changes.metrics} counters={counters} />
        </div>
        {context}
        {readOnly ? <p className="lo-hint">{STRINGS.readOnly}</p> : null}
        {layout === 'review' ? <ReviewBody resolved={resolved} /> : <StoryBody resolved={resolved} />}
        {footer}
      </div>
    </LayoutContext>
  );
}
