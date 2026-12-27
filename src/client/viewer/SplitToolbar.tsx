import { useViewer } from './context.ts';
import { ComparisonControls } from './ComparisonControls.tsx';
import { useCarriedFilter } from './carried-filters.ts';
import { groupRepeats, levelCounts } from './console/model.ts';
import { ConsoleToolbar } from './console/ConsoleToolbar.tsx';
import { filterRows, markFocus, NO_FILTER, statusCounts, typeCounts } from './network/model.ts';
import { NetworkToolbar } from './network/NetworkToolbar.tsx';
import { PerformanceControls } from './performance/PerformanceControls.tsx';
import { buildNetworkRows } from './network/model.ts';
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
  const [network, setNetwork] = useCarriedFilter('network', { ...NO_FILTER, preflight: false });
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
    const counted = rows.filter((row) => network.preflight === true || row.entry.method !== 'OPTIONS');
    return (
      <ComparisonControls>
        <NetworkToolbar
          comparison
          counts={statusCounts(counted)}
          types={typeCounts(counted)}
          filter={{ ...network, preflight: network.preflight === true }}
          shown={filterRows(rows, { ...network, preflight: network.preflight === true }).length}
          onFilter={setNetwork}
          focusChip={Boolean(focus?.has.network)}
        />
      </ComparisonControls>
    );
  }
  if (panel === 'console') {
    const rows = columns.flatMap((column) => groupRepeats(column.bundle.console, focus));
    return (
      <ComparisonControls>
        <ConsoleToolbar
          comparison
          counts={levelCounts(rows)}
          level={level}
          text={text}
          shown={levelCounts(rows).all}
          onLevel={setLevel}
          onText={setText}
          focusChip={Boolean(focus?.has.console)}
        />
      </ComparisonControls>
    );
  }
  return null;
}
