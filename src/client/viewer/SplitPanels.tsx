import { type ContextType, type ReactNode, use, useState } from 'react';

import type { EditTimeline } from '../../shared/edits.ts';
import type { ReplayBundle } from '../../shared/replay.ts';
import { Identity } from '../compare/Identity.tsx';
import { usePlayer } from '../player.ts';
import { sortByAt } from '../timeline.ts';
import { usePluginContextSections } from '../plugins/PluginSlots.tsx';
import { CarriedFilters, createFilterCarry, SharedFilters } from './carried-filters.ts';
import { ContextPanel } from './ContextPanel.tsx';
import { useContextSchema } from './context-schema.ts';
import { useViewer } from './context.ts';
import { ConsoleCapture } from './console/ConsoleCapture.tsx';
import { buildNetworkRows, markFocus } from './network/model.ts';
import { NetworkPanel } from './network/NetworkPanel.tsx';
import { buildPerformance } from './performance.ts';
import { vitalsOf } from './performance/model.ts';
import { PerformancePanel } from './performance/PerformancePanel.tsx';
import type { OverviewSpec } from '../../shared/overview.ts';
import { OverviewForRecording } from './overview/OverviewPanel.tsx';
import { PanelForRecording } from './panels/AppPanel.tsx';
import { panelIdOfTab, panelOf, panelTabs } from './panels/model.ts';

/** One compared recording as the split panels show it. `focused` is the one the viewer's steps and edits belong to. */
export interface InspectorColumn {
  id: string;
  name: string;
  colour: number;
  label: string;
  bundle: ReplayBundle;
  focused: boolean;
  /** The overview spec this recording carries (its run's, else its bundle's); none means no Overview for it. */
  overview?: OverviewSpec | undefined;
  /** The summary of this recording's suite run, shown first in its Overview. */
  summary?: string | undefined;
}

export type SplitPanelName = 'overview' | 'console' | 'network' | 'performance' | 'context' | `panel:${string}`;

/** What only the focused recording has: its unedited source, its edits, the suite's review summary, the open request. */
export interface FocusedExtras {
  sourceBundle: ReplayBundle;
  timeline: EditTimeline | undefined;
  suiteSummary: string | undefined;
  expandedRequest: string | undefined;
}

/** The inspector's filters, shared by every column: one change filters them all. */
export function SharedFilterScope({ active, children }: { active: boolean; children: ReactNode }) {
  const carried = use(CarriedFilters);
  const [local] = useState(createFilterCarry);
  const store = carried ?? local;
  const [values, setValues] = useState<NonNullable<ContextType<typeof SharedFilters>>['values']>(() => ({
    network: store.read('network'),
    consoleLevel: store.read('consoleLevel'),
    consoleText: store.read('consoleText'),
  }));
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (active)
      setValues({
        network: store.read('network'),
        consoleLevel: store.read('consoleLevel'),
        consoleText: store.read('consoleText'),
      });
  }
  const write: SharedFiltersWrite = (key, value) => setValues((current) => ({ ...current, [key]: value }));
  // invariant: the provider stays mounted when `active` flips, so resizing across the breakpoint never remounts the dock.
  return (
    <CarriedFilters value={store}>
      <SharedFilters value={active ? { values, write } : undefined}>{children}</SharedFilters>
    </CarriedFilters>
  );
}
type SharedFiltersWrite = NonNullable<ContextType<typeof SharedFilters>>['write'];

/** A panel as one column per recording, each under its own name; filters, playhead and seeking are shared. */
export function SplitPanel({
  panel,
  columns,
  extras,
}: {
  panel: SplitPanelName;
  columns: readonly InspectorColumn[];
  extras: FocusedExtras;
}) {
  return (
    <div
      className="split-panel"
      style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
      data-testid={`split-${panel}`}
    >
      {columns.map((column, index) => (
        <section key={column.id} className="split-column" aria-label={column.label} data-testid="split-column" data-column={column.id}>
          <header className="split-column-head">
            <Identity tile={column} />
          </header>
          <div className="split-column-body">
            <ColumnBody
              panel={panel}
              column={column}
              others={columns.filter((other) => other.id !== column.id)}
              extras={extras}
              lead={index === 0}
            />
          </div>
        </section>
      ))}
    </div>
  );
}

function ColumnBody({
  panel,
  column,
  others,
  extras,
  lead,
}: {
  panel: SplitPanelName;
  column: InspectorColumn;
  others: readonly InspectorColumn[];
  extras: FocusedExtras;
  /** The first column, which carries the shared filters for every column. */
  lead: boolean;
}) {
  const { setExpandedRequest, setTab, focus } = useViewer();
  const { duration } = usePlayer();
  const contextSchema = useContextSchema();
  const contextSections = usePluginContextSections();
  const { bundle, focused } = column;
  // invariant: request ids are positional per recording, so only the focused column shares the viewer's open request;
  // every other column keeps its own, and one column's request never opens another's.
  const [ownRequest, setOwnRequest] = useState<string | undefined>();
  const source = focused ? extras.sourceBundle : bundle;
  const timeline = focused ? extras.timeline : undefined;
  const human = bundle.meta.source === 'human';
  const appPanelId = panelIdOfTab(panel);
  if (appPanelId !== undefined) {
    const title = panelTabs([bundle, ...others.map((other) => other.bundle)]).find((item) => item.id === appPanelId)?.title ?? appPanelId;
    return <PanelForRecording panel={panelOf(bundle, appPanelId)} title={title} />;
  }
  // why: the compared runs' markers apply to every column, so a baseline marks what the other run points at.
  const requests = markFocus(focused ? buildNetworkRows(source, timeline) : buildNetworkRows(source), focus);
  if (panel === 'overview')
    return (
      <OverviewForRecording
        bundle={bundle}
        rows={requests}
        summary={column.summary}
        suiteSummary={focused ? extras.suiteSummary : undefined}
        focused={focused}
        spec={column.overview}
      />
    );
  if (panel === 'console')
    return (
      <ConsoleCapture entries={sortByAt(bundle.console).entries} human={human} meta={source.meta} focusChip={Boolean(focus?.has.console)} />
    );
  if (panel === 'context') return <ContextPanel bundle={bundle} schema={contextSchema} sections={contextSections} />;
  if (panel === 'network')
    return (
      <NetworkPanel
        rows={requests}
        steps={bundle.steps}
        duration={duration}
        human={human}
        selected={focused ? extras.expandedRequest : ownRequest}
        onSelect={focused ? setExpandedRequest : setOwnRequest}
        peers={others.map((other) => ({ ...other, rows: buildNetworkRows(other.bundle) }))}
        captured={source.meta.captured}
        controls={lead}
        focusChip={Boolean(focus?.has.network)}
      />
    );
  const model = buildPerformance(source, timeline);
  return (
    <PerformancePanel
      model={model}
      requests={requests}
      steps={bundle.steps}
      duration={duration}
      peers={others.map((other) => ({ ...other, vitals: vitalsOf(other.bundle) }))}
      meta={bundle.meta}
      onOpenRequest={(id) => {
        if (focused) setExpandedRequest(id);
        else setOwnRequest(id);
        setTab('network');
      }}
    />
  );
}
