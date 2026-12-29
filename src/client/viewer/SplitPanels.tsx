import { type ContextType, type CSSProperties, Fragment, type ReactNode, use, useRef, useState } from 'react';
import { useGridWidth } from '../hooks/use-grid-width.ts';
import { useScrollEdges } from '../hooks/use-scroll-edges.ts';
import { AnnouncedColumn, ComparisonColumn } from './comparison-column.tsx';
import { SplitToolbar } from './SplitToolbar.tsx';

import type { EditTimeline } from '../../shared/edits.ts';
import type { ReplayBundle } from '../../shared/replay.ts';
import { Splitter } from '@/components/ui/splitter.tsx';
import { Identity } from '../compare/Identity.tsx';
import { type Playback, PlayerContext, usePlayer } from '../player.ts';
import { sortByAt } from '../timeline.ts';
import { readSplitWidths, writeSplitWidths } from '../views/settings.ts';
import { CarriedFilters, createFilterCarry, SharedFilters } from './carried-filters.ts';
import { useViewer } from './context.ts';
import { ConsoleCapture } from './console/ConsoleCapture.tsx';
import { buildNetworkRows, markFocus } from './network/model.ts';
import { NetworkPanel } from './network/NetworkPanel.tsx';
import { buildPerformance } from './performance.ts';
import { vitalsOf } from './performance/model.ts';
import { PerformancePanel } from './performance/PerformancePanel.tsx';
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
  player: Playback;
}

export type SplitPanelName = 'console' | 'network' | 'performance' | `panel:${string}`;

/** What only the focused recording has: its unedited source, its edits, the open request. */
export interface FocusedExtras {
  sourceBundle: ReplayBundle;
  timeline: EditTimeline | undefined;
  expandedRequest: string | undefined;
}

/** The inspector's filters, shared by every column: one change filters them all. */
export function SharedFilterScope({ active, children }: { active: boolean; children: ReactNode }) {
  const linked = use(SharedFilters);
  const carried = use(CarriedFilters);
  const [local] = useState(createFilterCarry);
  const store = carried ?? local;
  const [values, setValues] = useState<Shared['values']>(() => ({
    network: store.read('network'),
    consoleLevel: store.read('consoleLevel'),
    consoleText: store.read('consoleText'),
  }));
  const [searches, setSearches] = useState<Shared['searches']>({});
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
  const write: Shared['write'] = (key, value) => setValues((current) => ({ ...current, [key]: value }));
  const openSearch: Shared['openSearch'] = (key, by) => setSearches((current) => ({ ...current, [key]: by }));
  // invariant: the provider stays mounted when `active` flips, so resizing across the breakpoint never remounts the dock.
  return (
    <CarriedFilters value={store}>
      <SharedFilters value={linked ?? (active ? { values, write, searches, openSearch } : undefined)}>{children}</SharedFilters>
    </CarriedFilters>
  );
}
type Shared = NonNullable<ContextType<typeof SharedFilters>>;

/**
 * Narrower than this, a compare column stops shrinking: the columns that no longer fit scroll sideways instead.
 * why: below it a request's path has no room beside its status and duration, and column names run into each other.
 */
export const MIN_COLUMN_WIDTH = 320;

/** The least width `count` columns and their 1 px seams need to each keep MIN_COLUMN_WIDTH. */
export const minColumnsWidth = (count: number) => count * MIN_COLUMN_WIDTH + Math.max(0, count - 1);

const equalWidths = (count: number) => Array.from({ length: count }, () => 1);
// why: the seams are `auto` tracks between the columns, each as wide as its 1 px line.
export const gridColumns = (widths: readonly number[]) => widths.map((part) => `minmax(0, ${part}fr)`).join(' auto ');

/** Each column's width in pixels, sharing the grid's width less the 1 px seams. */
export function columnPixels(widths: readonly number[], width: number) {
  const total = widths.reduce((sum, part) => sum + part, 0);
  const room = Math.max(0, width - (widths.length - 1));
  return widths.map((part) => (room * part) / total);
}

/** The seam after column `index` moved so that column is `size` px wide: only it and the next column change. */
export function resizeColumns(widths: readonly number[], width: number, index: number, size: number) {
  const pixels = columnPixels(widths, width);
  const pair = (widths[index] ?? 0) + (widths[index + 1] ?? 0);
  const pairPixels = (pixels[index] ?? 0) + (pixels[index + 1] ?? 0);
  if (!pairPixels) return [...widths];
  const next = [...widths];
  next[index] = (pair * size) / pairPixels;
  next[index + 1] = pair - next[index];
  return next;
}

/** The columns' relative widths, remembered per column count. */
function useSplitWidths(count: number, width: number) {
  const [saved, setSaved] = useState(() => readSplitWidths(count));
  const widths = saved?.length === count ? saved : equalWidths(count);
  const resized = (index: number, size: number) => resizeColumns(widths, width, index, size);
  const commit = (index: number, size: number) => {
    const next = resized(index, size);
    writeSplitWidths(next);
    setSaved(next);
  };
  return { widths, pixels: columnPixels(widths, width), resized, commit };
}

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
  const grid = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const least = minColumnsWidth(columns.length);
  // why: the columns share the room the panel has, or `least` when that is too little and the panel scrolls sideways.
  const room = useGridWidth(scroller);
  const edges = useScrollEdges(scroller);
  const { widths, pixels, resized, commit } = useSplitWidths(columns.length, Math.max(least, room));
  return (
    <div className="split-inspector">
      <SplitToolbar panel={panel} columns={columns} extras={extras} />
      <div className="split-scroll-frame" data-edges={edges} data-testid="split-scroll-frame">
        <div ref={scroller} className="split-scroll" data-testid="split-scroll">
          <div
            ref={grid}
            className="split-panel"
            style={{ gridTemplateColumns: gridColumns(widths), '--split-least': `${least}px` } as CSSProperties}
            data-testid={`split-${panel}`}
          >
            {columns.map((column, index) => {
              const next = columns[index + 1];
              const size = pixels[index] ?? 0;
              const pair = size + (pixels[index + 1] ?? 0);
              return (
                <Fragment key={column.id}>
                  <section className="split-column" aria-label={column.label} data-testid="split-column" data-column={column.id}>
                    <header className="split-column-head">
                      <Identity tile={column} />
                    </header>
                    <div className="split-column-body">
                      <PlayerContext value={column.player}>
                        <ComparisonColumn value>
                          <AnnouncedColumn value={index === 0}>
                            <ColumnBody
                              panel={panel}
                              column={column}
                              others={columns.filter((other) => other.id !== column.id)}
                              extras={extras}
                            />
                          </AnnouncedColumn>
                        </ComparisonColumn>
                      </PlayerContext>
                    </div>
                  </section>
                  {next ? (
                    <Splitter
                      orientation="vertical"
                      side="start"
                      value={Math.round(size)}
                      min={MIN_COLUMN_WIDTH}
                      max={Math.max(MIN_COLUMN_WIDTH, Math.round(pair - MIN_COLUMN_WIDTH))}
                      defaultValue={Math.round(pair / 2)}
                      onChange={(value) => commit(index, value)}
                      onPreview={(value) => grid.current?.style.setProperty('grid-template-columns', gridColumns(resized(index, value)))}
                      label={`Width of ${column.name} beside ${next.name}`}
                      testId="split-seam"
                    />
                  ) : null}
                </Fragment>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function useColumnRequest(bundleId: string, panel: SplitPanelName) {
  // invariant: request ids are positional per recording, so only the focused column shares the viewer's open request;
  // every other column keeps its own, and one column's request never opens another's.
  const [ownRequest, setOwnRequest] = useState<string | undefined>();
  const [ownBundleId, setOwnBundleId] = useState(bundleId);
  if (ownBundleId !== bundleId) {
    setOwnBundleId(bundleId);
    setOwnRequest(undefined);
  }
  // invariant: leaving Network forgets a column's own open request, as it does the viewer's, so the tab reopens on its list.
  if (panel !== 'network' && ownRequest !== undefined) setOwnRequest(undefined);
  return [ownRequest, setOwnRequest] as const;
}

function ColumnBody({
  panel,
  column,
  others,
  extras,
}: {
  panel: SplitPanelName;
  column: InspectorColumn;
  others: readonly InspectorColumn[];
  extras: FocusedExtras;
}) {
  const { setExpandedRequest, setTab, focus } = useViewer();
  const { duration } = usePlayer();
  const { bundle, focused } = column;
  const [ownRequest, setOwnRequest] = useColumnRequest(bundle.meta.id, panel);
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
  if (panel === 'console')
    return (
      <ConsoleCapture entries={sortByAt(bundle.console).entries} human={human} meta={source.meta} focusChip={Boolean(focus?.has.console)} />
    );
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
