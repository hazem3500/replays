import type { OverviewSpec } from '../../../../shared/overview.ts';
import type { ReplayBundle } from '../../../../shared/replay.ts';
import { IDLE_OVERVIEW_DOC, type OverviewDoc, previewsDefaultOverview } from '../../../hooks/use-overview-doc.ts';
import { type Playback, usePlayer } from '../../../player.ts';
import { buildNetworkRows, type NetworkRow } from '../../network/model.ts';
import { contextFacts } from '../context-facts.ts';
import { LayoutSkeleton } from '../layout/LayoutOverview.tsx';
import { overviewData, OverviewForRecording } from '../OverviewPanel.tsx';
import { type GlanceRecording, OverviewGlance } from './Glance.tsx';

/** One compared recording as the merged Overview reads it. */
export interface OverviewSide {
  id: string;
  name: string;
  colour: number;
  bundle: ReplayBundle;
  focused: boolean;
  player: Playback;
  /** The suite declared this recording the comparison's baseline. */
  baseline?: boolean | undefined;
  overview?: OverviewSpec | undefined;
  summary?: string | undefined;
}

/**
 * The Overview tab: one page for the recording on show, or for every compared recording when `sides` are given.
 * The focused recording reads its living overview document, which wins over the spec it shipped with;
 * `?overview=default` shows the page as it is with nothing written.
 */
export function OverviewTab({
  bundle,
  rows,
  summary,
  suiteSummary,
  spec: authored,
  doc = IDLE_OVERVIEW_DOC,
  sides,
}: {
  bundle: ReplayBundle;
  /** The focused recording's requests, on the edited timeline when it has edits. */
  rows: readonly NetworkRow[];
  summary?: string | undefined;
  suiteSummary?: string | undefined;
  spec?: OverviewSpec | undefined;
  doc?: OverviewDoc | undefined;
  /** Every compared recording, the focused one among them; absent for a recording on its own. */
  sides?: readonly OverviewSide[] | undefined;
}) {
  const player = usePlayer();
  const preview = previewsDefaultOverview();
  if (!preview && doc.loading && authored?.version !== 1) return <LayoutSkeleton />;
  const own = preview ? undefined : (doc.spec ?? authored);
  const list: readonly OverviewSide[] =
    sides && sides.length > 1
      ? sides
      : [
          {
            id: bundle.meta.id,
            name: bundle.meta.title ?? bundle.meta.id,
            colour: 0,
            bundle,
            focused: true,
            player,
            summary,
          },
        ];
  const compared = list.length > 1;
  const recordings = list.map((item): GlanceRecording => {
    const itemRows = item.focused ? rows : buildNetworkRows(item.bundle);
    const stored = preview ? undefined : item.overview;
    const spec = item.focused ? own : stored;
    const itemSummary = item.focused ? summary : item.summary;
    const page = {
      bundle: item.bundle,
      rows: itemRows,
      summary: itemSummary,
      suiteSummary: item.focused ? suiteSummary : undefined,
      spec: item.focused ? authored : item.overview,
      doc: item.focused ? doc : undefined,
      focused: item.focused,
      peerContexts: list.filter((other) => other.id !== item.id).map((other) => other.bundle),
    };
    return {
      side: {
        id: item.id,
        name: item.name,
        colour: compared ? item.colour : undefined,
        baseline: Boolean(item.baseline),
        focused: item.focused,
        data: { ...overviewData(item.bundle, itemRows), performance: item.bundle.performance },
        duration: item.player.duration,
        spec,
        summary: itemSummary,
        facts: contextFacts(item.bundle),
      },
      player: item.player,
      page: <OverviewForRecording {...page} />,
      contextPage: <OverviewForRecording {...page} contextOpen />,
    };
  });
  return <OverviewGlance recordings={recordings} suiteSummary={suiteSummary} />;
}
