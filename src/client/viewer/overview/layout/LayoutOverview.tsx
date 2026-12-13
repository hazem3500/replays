import { useState, type ReactNode } from 'react';

import type { LayoutCard, OverviewAnchor, OverviewLayoutName, OverviewLayoutSpec } from '../../../../shared/overview.ts';
import type { ReplayBundle } from '../../../../shared/replay.ts';
import type { useOverviewDoc } from '../../../hooks/use-overview-doc.ts';
import { usePlayer } from '../../../player.ts';
import { useApplyFilters } from '../../carried-filters.ts';
import { useViewer } from '../../context.ts';
import { guideFilters } from '../guide-step.ts';
import type { OverviewData } from '../resolve.ts';
import { DataBlock, Scope, Stats } from './Data.tsx';
import { anchorTime, resolveLayout } from './defaults.ts';
import { SourceLabel } from './SlotEdit.tsx';
import { HeroSlot, LookHereSlot, VerdictSlot } from './Slots.tsx';
import { TimelineSlot } from './Timeline.tsx';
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

type Doc = ReturnType<typeof useOverviewDoc>;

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
  /** The fixed context strip: viewer chrome above the slots, never something an author fills. */
  context?: ReactNode;
  footer?: ReactNode;
}) {
  const player = usePlayer();
  const { goToStep, setTab, notify } = useViewer();
  const applyFilters = useApplyFilters();
  const [picked, setPicked] = useState<OverviewLayoutName>();
  const data = { ...base, performance: bundle.performance };
  const resolved = resolveLayout(spec, data, player.duration);
  const layout = picked ?? resolved.layout;
  const editable = focused && !readOnly;
  const seek = (anchor: OverviewAnchor) => {
    // why: only the focused recording's steps are the viewer's steps, so other columns seek by time.
    if (focused && anchor.step !== undefined && anchor.at === undefined) goToStep(anchor.step);
    else player.seek(anchorTime(anchor, data.steps));
  };
  const value: LayoutContextValue = {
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
      setTab(card.tab);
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
  const choose = (name: OverviewLayoutName) => {
    setPicked(name);
    if (editable) void doc.layout(name, spec);
  };
  const counters = resolved.data.filter((block) => block.kind === 'counter');
  const charts = resolved.data.filter((block) => block.kind === 'chart');
  const tracks = resolved.data.filter((block) => block.kind === 'tracks');
  const hero = <HeroSlot hero={resolved.hero} moments={resolved.timeline.moments} />;
  const timeline = <TimelineSlot id={resolved.timeline.id} moments={resolved.timeline.moments} />;
  const lookHere = <LookHereSlot cards={resolved.lookHere} />;
  // why: the first chart and the first tracks share one axis and one playhead; anything else is quieter, further down.
  const rest = [...charts.slice(1), ...tracks.slice(1)];
  return (
    <LayoutContext value={value}>
      <div className="ov lo" data-layout={layout} aria-label={STRINGS.label} data-testid="overview-panel">
        {context}
        <div className="lo-top">
          <VerdictSlot verdict={resolved.verdict} />
          <LayoutSwitch value={layout} onChange={choose} />
        </div>
        {readOnly ? <p className="lo-hint">{STRINGS.readOnly}</p> : null}
        {layout === 'review' ? (
          <>
            <div className="lo-now">
              {hero}
              <div className="lo-instrument">
                <Stats id={resolved.changes.id} metrics={resolved.changes.metrics} counters={counters} />
                {charts[0] || tracks[0] ? <Scope chart={charts[0]} tracks={tracks[0]} /> : null}
                <SourceLabel slot="data" id={resolved.data[0]?.id ?? 'data'} />
              </div>
            </div>
            <div className="lo-pair">
              {lookHere}
              {timeline}
            </div>
            {rest.length ? (
              <div className="lo-charts">
                {rest.map((block) => (
                  <DataBlock key={block.id} block={block} />
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className="lo-now" data-story>
              {hero}
              {timeline}
            </div>
            {lookHere}
          </>
        )}
        {footer}
      </div>
    </LayoutContext>
  );
}
