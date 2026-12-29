import { useViewer } from './context.ts';
import { ComparisonControls } from './ComparisonControls.tsx';
import { useCarriedFilter } from './carried-filters.ts';
import { filterRows as filterConsoleRows, groupRepeats, levelCounts } from './console/model.ts';
import { ConsoleToolbar } from './console/ConsoleToolbar.tsx';
import { buildNetworkRows, filterRows, isHiddenPreflight, markFocus, NO_FILTER, statusCounts, typeCounts } from './network/model.ts';
import { NetworkToolbar } from './network/NetworkToolbar.tsx';
import { PerformanceControls } from './performance/PerformanceControls.tsx';
import type { FocusedExtras, InspectorColumn, SplitPanelName } from './SplitPanels.tsx';

export function SplitToolbar({
  panel,
  columns,
  extras,
}: {
  panel: SplitPanelName;
  columns: readonly InspectorColumn[];
  extras: FocusedExtras;
}) {
  const { focus } = useViewer();
  const [network, setNetwork] = useCarriedFilter('network', NO_FILTER);
  const [level, setLevel] = useCarriedFilter('consoleLevel', 'all');
  const [text, setText] = useCarriedFilter('consoleText', '');
  if (panel === 'performance')
    return (
      <ComparisonControls>
        <PerformanceControls />
      </ComparisonControls>
    );
  if (panel === 'network') {
    const rows = columns.flatMap((column) =>
      markFocus(column.focused ? buildNetworkRows(extras.sourceBundle, extras.timeline) : buildNetworkRows(column.bundle), focus),
    );
    const counted = rows.filter((row) => !isHiddenPreflight(row, network));
    const shown = filterRows(rows, network).length;
    return (
      <ComparisonControls>
        <NetworkToolbar
          comparison
          counts={statusCounts(counted)}
          types={typeCounts(counted)}
          filter={network}
          shown={shown}
          announce={{ total: counted.length, replays: columns.length }}
          onFilter={setNetwork}
          focusChip={Boolean(focus?.has.network)}
        />
      </ComparisonControls>
    );
  }
  if (panel === 'console') {
    const rows = columns.flatMap((column) => groupRepeats(column.bundle.console, focus));
    const counts = levelCounts(rows);
    const shown = levelCounts(filterConsoleRows(rows, level, text)).all;
    return (
      <ComparisonControls>
        <ConsoleToolbar
          comparison
          counts={counts}
          level={level}
          text={text}
          shown={shown}
          announce={{ total: counts.all, replays: columns.length }}
          onLevel={setLevel}
          onText={setText}
          focusChip={Boolean(focus?.has.console)}
        />
      </ComparisonControls>
    );
  }
  return null;
}
