import { GlobeIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Splitter } from '@/components/ui/splitter.tsx';
import { useElementWidth } from '../../hooks/use-element-width.ts';
import { cssVars } from '../../lib/css-vars.ts';

import type { ReplayCaptured, ReplayStep } from '../../../shared/replay.ts';
import { useFailedRequestOnOpen } from '../../hooks/use-failed-request-on-open.ts';
import { useNarrowerThan } from '../../hooks/use-narrower-than.ts';
import { Button } from '@/components/ui/button.tsx';
import { Empty } from '../Empty.tsx';
import {
  filterRows,
  NO_FILTER,
  type NetworkFilter,
  type NetworkRow,
  slowestMeasured,
  type StatusFilter,
  statusCounts,
  typeCounts,
} from './model.ts';
import { useCarriedFilter } from '../carried-filters.ts';
import { clearLinkedFocus, LINKED_WINDOW_MS, setLinkedFocus, useLinkedNearest } from '../linked-focus.ts';
import { LabelSearch } from './label-search.ts';
import { NetworkList } from './NetworkList.tsx';
import { searchWords } from './request-label.ts';
import { NetworkTimeline } from './NetworkTimeline.tsx';
import { sortNetworkRows, type NetworkSort } from './sort.ts';
import { NetworkTally } from './NetworkTally.tsx';
import { NetworkToolbar } from './NetworkToolbar.tsx';
import { type NetworkPeer, RequestDetail } from './RequestDetail.tsx';
// oxlint-disable-next-line import/no-unassigned-import -- why: the panel's styles load with the lazy inspector chunk, not with every page.
import './network.css';

export type { NetworkPeer } from './RequestDetail.tsx';

/** Narrower than this, the detail takes the list's place instead of sitting beside it. */
const SIDE_DETAIL_MIN_WIDTH = 760;
const NO_PEERS: readonly NetworkPeer[] = [];
/** The time range is this recording's clock; another run starts without it. */
const withoutRange = (filter: NetworkFilter): NetworkFilter => ({ ...filter, range: undefined });

const STRINGS = {
  humanTitle: 'Network wasn’t recorded',
  human: 'This recording was imported from rrweb, so console and network weren’t captured.',
  noneTitle: 'No requests were recorded',
  none: 'No network requests were captured during this session.',
  noMatchTitle: 'No matching requests',
  noMatch: 'Nothing matches these filters.',
  clear: 'Show every request',
};

function emptyCopy(total: number, human: boolean) {
  if (total) return { title: STRINGS.noMatchTitle, body: STRINGS.noMatch };
  return human ? { title: STRINGS.humanTitle, body: STRINGS.human } : { title: STRINGS.noneTitle, body: STRINGS.none };
}

/**
 * The Network tab: what failed or was slow, and when. Status chips (the filters and the summary), a timeline for "when" (collapsible), the list for "how long", and the selected
 * request's detail beside it or, on a narrow panel, in its place.
 */
export function NetworkPanel({
  rows,
  steps,
  duration,
  human,
  selected,
  onSelect,
  peers,
  captured,
  controls = true,
  focusChip = false,
}: {
  rows: readonly NetworkRow[];
  steps: readonly ReplayStep[];
  duration: number;
  human: boolean;
  selected: string | undefined;
  onSelect: (id?: string, auto?: boolean) => void;
  peers?: readonly NetworkPeer[] | undefined;
  /** What the recording kept (`meta.captured`), for the detail's body sections. */
  captured?: ReplayCaptured | undefined;
  /** False in a compare column beside the one holding the shared filters: this column shows only its own counts. */
  controls?: boolean;
  /** A comparison column: Focus shows even at 0, because another compared run has markers. */
  focusChip?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const stacked = useNarrowerThan(panel, SIDE_DETAIL_MIN_WIDTH);
  useFailedRequestOnOpen({ panel, rows, selected, onSelect, sideWidth: SIDE_DETAIL_MIN_WIDTH });
  const panelWidth = useElementWidth(panel, SIDE_DETAIL_MIN_WIDTH);
  const [detailWidth, setDetailWidth] = useState(400);
  const [chosen, setFilter] = useCarriedFilter('network', NO_FILTER, withoutRange);
  const [hovered, setHovered] = useState<string>();
  const [sort, setSort] = useState<NetworkSort>({ key: 'time', direction: 'ascending' });
  const counts = statusCounts(rows);
  const filter = usableFilter(chosen, counts, focusChip);
  const unranged = filterRows(rows, { ...filter, range: undefined });
  const shown = filter.range ? filterRows(unranged, { ...NO_FILTER, range: filter.range }) : unranged;
  const words = searchWords(filter.text);
  // why: hovering a request marks its moment on the scrubber and outlines its cause on the stage; the scrubber (or a
  // beat) pointing near a request lights that row back.
  const hover = (id?: string) => {
    setHovered(id);
    const row = id ? rows.find((candidate) => candidate.id === id) : undefined;
    if (row) setLinkedFocus({ at: row.at, source: 'network', id: row.id });
    else clearLinkedFocus('network');
  };
  const linkedIndex = useLinkedNearest(
    shown.map((row) => row.at),
    LINKED_WINDOW_MS,
    'network',
  );
  const linkedId = shown[linkedIndex]?.id;
  const litId = hovered ?? linkedId ?? selected;
  const lit = litId ? [litId] : [];
  const open = selected ? rows.find((row) => row.id === selected) : undefined;
  const empty = <NetworkEmpty total={rows.length} human={human} onClear={() => setFilter(NO_FILTER)} />;
  return (
    <div
      ref={panel}
      className="np"
      style={cssVars({ '--np-detail-width': `${Math.min(detailWidth, Math.max(280, panelWidth - 320))}px` })}
      data-stacked={stacked || undefined}
      data-open={open ? '' : undefined}
    >
      {controls ? (
        <NetworkToolbar
          counts={counts}
          types={typeCounts(rows)}
          filter={filter}
          shown={shown.length}
          onFilter={setFilter}
          focusChip={focusChip}
        />
      ) : (
        <NetworkTally counts={counts} shown={shown.length} text={filter.text} onText={(text) => setFilter({ ...filter, text })} />
      )}
      {rows.length ? (
        <NetworkTimeline
          rows={unranged}
          duration={duration}
          range={filter.range}
          onRange={(range) => setFilter({ ...filter, range })}
          lit={lit}
          onLight={(ids) => hover(ids[0])}
        />
      ) : null}
      <div className="np-body">
        <div className="np-list" hidden={(stacked && open !== undefined) || undefined}>
          <LabelSearch value={words}>
            <NetworkList
              rows={sortNetworkRows(shown, sort, steps)}
              sort={sort}
              onSort={setSort}
              steps={steps}
              ceiling={slowestMeasured(rows)}
              selected={selected}
              onSelect={onSelect}
              onHover={hover}
              highlight={hovered ?? linkedId}
              empty={empty}
            />
          </LabelSearch>
        </div>
        {open && !stacked ? (
          <Splitter
            orientation="vertical"
            side="end"
            value={detailWidth}
            min={280}
            max={Math.max(280, panelWidth - 320)}
            defaultValue={400}
            onChange={setDetailWidth}
            onPreview={(size) => panel.current?.style.setProperty('--np-detail-width', `${size}px`)}
            label="Request details width"
          />
        ) : null}
        {open ? (
          <RequestDetail
            row={open}
            rows={rows}
            steps={steps}
            peers={peers ?? NO_PEERS}
            stacked={stacked}
            captured={captured}
            onSelect={onSelect}
          />
        ) : null}
      </div>
    </div>
  );
}

// why: Focus carried over from a run that marked requests shows every request on a run that marks none.
function usableFilter(chosen: NetworkFilter, counts: Record<StatusFilter, number>, focusChip: boolean): NetworkFilter {
  return chosen.status === 'focus' && counts.focus === 0 && !focusChip ? { ...chosen, status: 'all' } : chosen;
}

function NetworkEmpty({ total, human, onClear }: { total: number; human: boolean; onClear: () => void }) {
  const copy = emptyCopy(total, human);
  const action = total ? (
    <Button variant="outline" size="sm" onClick={onClear}>
      {STRINGS.clear}
    </Button>
  ) : undefined;
  return (
    <Empty icon={GlobeIcon} title={copy.title} action={action}>
      {copy.body}
    </Empty>
  );
}
