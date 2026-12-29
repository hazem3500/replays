import { useQueries } from '@tanstack/react-query';
import { ArrowUpRightIcon } from 'lucide-react';
import { type ComponentProps, useState } from 'react';

import { DropdownMenuItem } from '@/components/ui/dropdown-menu.tsx';

import { MOBILE_QUERY, useMediaQuery } from '../media.ts';
import { formatSeconds, parsePermalink } from '../permalink.ts';
import { replayQuery } from '../queries.ts';
import { shortcutFor } from '../shortcuts.ts';
import { notify } from '../toast.ts';
import { Viewer } from '../Viewer.tsx';
import { FailureShell } from '../routing/states.tsx';
import { ViewerSkeleton } from '../ViewerSkeleton.tsx';
import { useCompareSession } from '../hooks/use-compare-session.ts';
import { useCompareVisibility } from '../hooks/use-compare-visibility.ts';
import { shownReplays } from './visibility.ts';
import { ReplayVisibility, type ReplayVisibilityState } from './ReplayVisibility.tsx';
import { useWindowKeydown } from '../hooks/use-window-keydown.ts';
import { readSideBySide, writeSideBySide } from '../views/settings.ts';
import { CompareStage } from './CompareStage.tsx';
import type { TileCommands } from './CompareTile.tsx';
import { LayoutMenuItems, LayoutSwitch } from './LayoutSwitch.tsx';
import { ScopeSwitch } from './ScopeSwitch.tsx';
import { CompareSummary } from './CompareSummary.tsx';
import { differences, divergenceText, earliestDivergence, isOnlyDifference, nextDifference, ONLY_DIFFERENCE } from './diverge.ts';
import { mergesOverview, SPLIT_PANELS_QUERY, showsPhoneSwitch, splitsPanels } from './layout.ts';
import type { CompareLayout } from './compare-search.ts';
import { type CompareTile, compareTiles, isLoaded, type LoadedTile } from './tiles.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the comparison's styles load with its lazy chunk, not with every page.
import './compare.css';

export interface CompareRecording {
  id: string;
  /** A suite run's label; else the recording's title. */
  label?: string | undefined;
  /** What the stage calls it, instead of the name derived from the labels. */
  name?: string | undefined;
  removable?: boolean;
  /** The colour a suite run already shows in its sidebar row. */
  colour?: number | undefined;
  /** The comparison's declared baseline (a suite's baseline target). */
  baseline?: boolean | undefined;
}

type ViewerProps = ComponentProps<typeof Viewer>;
/** Viewer props the page itself decides (a suite's run title, status, menus); the comparison owns the rest. */
export type ComparePageProps = Omit<
  ViewerProps,
  | 'bundle'
  | 'player'
  | 'stage'
  | 'headerActions'
  | 'inspectorScope'
  | 'inspectorPeers'
  | 'inspectorColumns'
  | 'inspectorSides'
  | 'comparing'
  | 'stageSize'
  | 'onCompareWith'
  | 'compareSummary'
>;

export interface CompareViewerProps {
  recordings: readonly CompareRecording[];
  focus: string;
  layout: CompareLayout;
  onFocus: (id: string) => void;
  onLayout: (layout: CompareLayout) => void;
  /** "Compare with…" picked another recording. */
  onAdd: (id: string) => void;
  onRemove?: ((id: string) => void) | undefined;
  /** The recording on its own at `seconds` (its viewer page). */
  href: (id: string, seconds: string) => string;
  /** The shared playhead the link opens at (`t` from compare-search.ts), in ms. */
  time?: number | undefined;
  /** The page's own viewer props for the focused recording (a suite run's title, status and menus). */
  page?: ComparePageProps | undefined;
  /** The expanded suite sidebar already presents each run's summary. */
  hideCompareSummary?: boolean;
}

/**
 * The replay viewer comparing recordings: the same top bar, transport, shortcuts, steps and inspector, scoped to
 * the focused recording, with every recording on the stage on one shared clock. It opens once the first set of
 * recordings has settled, so the transport starts with the full timeline; later additions load in their tile.
 */
export function CompareViewer(props: CompareViewerProps) {
  const visibility = useCompareVisibility(props.recordings);
  const results = useQueries({
    queries: props.recordings.map((recording) => ({
      ...replayQuery(recording.id),
      enabled: !visibility.hidden.includes(recording.id),
    })),
  });
  const allTiles = compareTiles(
    props.recordings.map((recording, index) => ({
      ...recording,
      bundle: results[index]?.data,
      failure: results[index]?.error?.message,
    })),
  );
  const visible = shownReplays(allTiles, visibility.hidden);
  const baseline = visible.find((tile) => tile.baseline) ?? visible[0];
  const tiles = visible.map((tile) => ({
    ...tile,
    baseline: allTiles.some((item) => item.baseline) && tile.id === baseline?.id,
  }));
  const [opened, setOpened] = useState(false);
  const settled = results.every(
    (result, index) => visibility.hidden.includes(props.recordings[index]?.id ?? '') || result.data !== undefined || result.isError,
  );
  const first = tiles.find(isLoaded);
  if (!opened && settled && first) setOpened(true);
  const skeleton = <ViewerSkeleton label="Loading recordings" comparing={props.layout === 'grid' ? tiles.length : 0} />;
  if (!first)
    return settled ? (
      <>
        <ReplayVisibility tiles={allTiles} hidden={visibility.hidden} onChange={visibility.change} />
        <CompareFailed tiles={tiles} />
      </>
    ) : (
      skeleton
    );
  if (!opened) return skeleton;
  const focused = tiles.find((tile): tile is LoadedTile => tile.id === props.focus && isLoaded(tile)) ?? first;
  return (
    <CompareSessionView
      compare={props}
      tiles={tiles}
      focused={focused}
      visibility={{ tiles: allTiles, hidden: visibility.hidden, onChange: visibility.change }}
    />
  );
}

function failureOf(tiles: readonly CompareTile[]) {
  const reason = tiles.find((tile) => tile.failure)?.failure;
  if (reason) return reason;
  return 'The recordings could not be loaded';
}

function CompareFailed({ tiles }: { tiles: readonly CompareTile[] }) {
  return <FailureShell thing="comparison" failure={failureOf(tiles)} />;
}

/** Phones: the recording on show, on its own at this moment (desktop has it on the tile). */
function OpenOnItsOwnItem({ name, onSelect }: { name: string; onSelect: () => void }) {
  return (
    <DropdownMenuItem onClick={onSelect} data-testid="open-on-its-own">
      <ArrowUpRightIcon aria-hidden="true" />
      Open {name} on its own
    </DropdownMenuItem>
  );
}

/** `#step-n` wins over `t`, as in the single viewer; a step is the focused recording's. */
function linkedTime(focused: LoadedTile, time: number | undefined) {
  const { steps } = focused.bundle;
  const { step } = parsePermalink('', location.hash, steps.length);
  if (step === undefined) return time === undefined ? undefined : { at: time, own: false };
  const at = steps[step]?.at;
  return at === undefined ? undefined : { at, own: true };
}

/** Every loaded recording as the one Overview reads it, or nothing when the Overview is about the focused recording alone. */
function overviewSides(ready: readonly LoadedTile[], focus: string, session: ReturnType<typeof useCompareSession>, merged: boolean) {
  if (!merged) return undefined;
  return ready.map(({ id, name, colour, bundle, baseline }) => ({
    id,
    name,
    colour,
    bundle,
    baseline,
    focused: id === focus,
    player: session.playerFor({ id, bundle }),
  }));
}

function CompareSessionView({
  compare,
  tiles,
  focused,
  visibility,
}: {
  compare: CompareViewerProps;
  tiles: CompareTile[];
  focused: LoadedTile;
  visibility: ReplayVisibilityState;
}) {
  const { layout, onFocus, onLayout } = compare;
  const [initial] = useState(() => linkedTime(focused, compare.time));
  const session = useCompareSession(tiles, focused.id, initial, layout === 'single');
  const mobile = useMediaQuery(MOBILE_QUERY);
  const ready = tiles.filter(isLoaded);
  const split = splitsPanels({
    wide: useMediaQuery(SPLIT_PANELS_QUERY),
    layout,
    count: ready.length,
  });
  const [sideBySide, setSideBySide] = useState(readSideBySide);
  const summary = !compare.hideCompareSummary && !showsPhoneSwitch({ mobile, layout, count: visibility.tiles.length });
  const peers = ready
    .filter((tile) => tile.id !== focused.id)
    .map(({ id, name, colour, label, bundle }) => ({ id, name, colour, label, bundle }));
  const parting = earliestDivergence(focused, peers);
  const other = parting?.other ?? peers[0];
  const differenceTimes = other ? differences(focused.bundle, other.bundle) : [];
  const splitLine = parting?.divergence.index
    ? divergenceText(parting.divergence, { focus: focused.name, other: parting.other.name }, focused.bundle.steps).lead
    : undefined;

  useWindowKeydown((event) => {
    if (document.querySelector('[role="dialog"]')) return;
    const action = shortcutFor(event, event.target instanceof HTMLElement ? event.target : null);
    if (action === 'next-difference') {
      const at = nextDifference(differenceTimes, session.player.getTime());
      if (at === undefined) return;
      event.preventDefault();
      if (isOnlyDifference(differenceTimes, session.player.getTime())) notify(ONLY_DIFFERENCE);
      else session.player.seek(at);
      return;
    }
    if (action !== 'next-run' && action !== 'previous-run') return;
    event.preventDefault();
    const index = ready.findIndex((tile) => tile.id === focused.id);
    const next = ready[(index + (action === 'next-run' ? 1 : -1) + ready.length) % ready.length];
    if (next) onFocus(next.id);
  });

  const commands: TileCommands = {
    onFocus,
    onSpotlight: (id) => {
      if (layout === 'spotlight' && id === focused.id) return onLayout('grid');
      onFocus(id);
      onLayout('spotlight');
    },
    onPlayPause: session.player.playPause,
    onRemove: compare.onRemove,
    onHide: tiles.length > 1 ? (id) => visibility.onChange([...visibility.hidden, id]) : undefined,
    href: compare.href,
  };

  return (
    <div className="compare-viewer" data-compare={layout} data-phone={mobile || undefined}>
      <Viewer
        {...compare.page}
        bundle={focused.bundle}
        player={session.player}
        stage={
          <CompareStage
            session={session}
            tiles={tiles}
            layout={layout}
            focus={focused.id}
            mobile={mobile}
            commands={commands}
            visibility={visibility}
          />
        }
        headerActions={mobile ? undefined : <LayoutSwitch value={layout} onChange={onLayout} />}
        menu={
          mobile ? (
            <>
              {compare.page?.menu}
              <OpenOnItsOwnItem
                name={focused.name}
                onSelect={() => window.open(compare.href(focused.id, formatSeconds(session.player.getTime())), '_blank', 'noopener')}
              />
              <LayoutMenuItems value={layout} onChange={onLayout} />
            </>
          ) : (
            compare.page?.menu
          )
        }
        inspectorScope={
          mobile ? undefined : (
            <ScopeSwitch
              tiles={tiles}
              focus={focused.id}
              onFocus={onFocus}
              sideBySide={
                split
                  ? {
                      on: sideBySide,
                      onChange: (on) => {
                        writeSideBySide(on);
                        setSideBySide(on);
                      },
                    }
                  : undefined
              }
            />
          )
        }
        inspectorPeers={peers}
        inspectorColumns={
          layout !== 'single' && visibility.tiles.length > 1 && sideBySide
            ? ready.map(({ id, name, colour, label, bundle }) => ({
                id,
                name,
                colour,
                label,
                bundle,
                focused: id === focused.id,
                player: session.playerFor({ id, bundle }),
              }))
            : undefined
        }
        inspectorSides={overviewSides(ready, focused.id, session, mergesOverview({ split, sideBySide, layout, count: ready.length }))}
        comparing={tiles.map((tile) => tile.id)}
        stageSize={visibility.tiles.length}
        onCompareWith={(id) =>
          visibility.hidden.includes(id) ? visibility.onChange(visibility.hidden.filter((hiddenId) => hiddenId !== id)) : compare.onAdd(id)
        }
        compareSummary={summary ? <CompareSummary tiles={ready} focus={focused.id} onFocus={onFocus} split={splitLine} /> : undefined}
      />
    </div>
  );
}
