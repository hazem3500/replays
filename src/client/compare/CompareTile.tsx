import { useOpacityMotion } from '../hooks/use-opacity-motion.ts';
import { type CSSProperties, useRef, useState } from 'react';

import type { ReplayBundle } from '../../shared/replay.ts';
import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { Hint } from '@/components/icon-button.tsx';
import { useViewerPresenceMotion } from '../hooks/use-viewer-presence-motion.ts';
import { PlayerContext } from '../player.ts';
import { useClockState } from '../hooks/use-clock.ts';
import { useTilePlayer } from '../hooks/use-tile-player.ts';
import { useTileCoverMotion } from '../hooks/use-tile-cover-motion.ts';
import { apiUrl } from '../api/fetch.ts';
import { freshPoster } from '../transitions/open-hint.ts';
import { formatSeconds } from '../permalink.ts';
import { plural } from '../plural.ts';
import type { Fidelity } from './clock.ts';
import type { Placement } from './layout.ts';
import type { CompareSession } from './session.ts';
import { Identity } from './Identity.tsx';
import { StepCaption } from '../viewer/StepCaption.tsx';
import { useViewer } from '../viewer/context.ts';
import type { CompareTile } from './tiles.ts';
import { useTileGlide } from '../hooks/use-tile-glide.ts';

const TILE_STRINGS = {
  loading: 'Loading recording',
  unavailable: (reason: string) => `Recorded page unavailable: ${reason}`,
  ended: 'Ended',
  spotlight: 'Spotlight',
  grid: 'Back to grid',
  open: 'Open on its own',
  remove: 'Remove from comparison',
  inspect: (name: string, errors: number) => `Show ${name} in the panels${errors ? `, ${plural(errors, 'error')}` : ''}`,
  playPause: 'Play or pause',
} as const;

export interface TileCommands {
  onFocus: (id: string) => void;
  /** Spotlight this tile, or back to the grid when it already is. */
  onSpotlight: (id: string) => void;
  onPlayPause: () => void;
  /** Takes a removable tile off the stage. */
  onRemove?: ((id: string) => void) | undefined;
  onHide?: ((id: string) => void) | undefined;
  /** The recording on its own at `seconds`. */
  href: (id: string, seconds: string) => string;
}

function placementStyle(placement: Placement | undefined): CSSProperties {
  if (!placement) return {};
  return {
    left: placement.x,
    top: placement.y,
    width: placement.width,
    height: placement.height,
  };
}

function tileName(tile: CompareTile, ended: boolean) {
  const errors = tile.errors ? `, ${plural(tile.errors, 'error')}` : '';
  return `${tile.label}${errors}${ended ? ', ended' : ''}`;
}

/** The caption row around a name: left padding, the swatch and its gap, and the space the hover actions reserve on the right. */
const LABEL_CHROME = 12 + 14 + 112;
const NAME_CHAR = 6.5;
/** Fewer visible characters than this say nothing about which recording a tile is ("D.", "W"). */
const MEANINGFUL_CHARS = 6;

/** The name would be cut to a stub: more than fits, and what fits is too short to tell recordings apart. */
function nameIsMeaningless(name: string, tileWidth: number) {
  const room = Math.floor((tileWidth - LABEL_CHROME) / NAME_CHAR);
  return room < name.length && room < MEANINGFUL_CHARS;
}

/** One compared recording: its picture on the shared clock, its name and colour, and a few hover actions. */
export function CompareTileView({
  session,
  tile,
  placement,
  focused,
  alone,
  fidelity,
  motion,
  commands,
}: {
  session: CompareSession;
  tile: CompareTile;
  placement: Placement | undefined;
  focused: boolean;
  alone: boolean;
  fidelity: Fidelity;
  motion: { enabled: boolean; showIdentity: boolean; captioned: boolean };
  commands: TileCommands;
}) {
  const ended = useClockState(session.clock, (snapshot) => snapshot.ended.has(tile.id));
  const role = placement?.role ?? 'flow';
  const single = role === 'single';
  const controlsPlayback = single || (!placement && focused);
  const hidden = role === 'hidden';
  const frame = useRef<HTMLElement>(null);
  useTileGlide(frame, placement, motion.enabled);
  const endedHere = ended && !single;
  const onHit = () => {
    if (controlsPlayback) commands.onPlayPause();
    else commands.onFocus(tile.id);
  };
  const onSpotlight = () => {
    if (!single && placement) commands.onSpotlight(tile.id);
  };

  return (
    <section
      ref={frame}
      className="ct-tile"
      style={placementStyle(placement)}
      data-tile={tile.colour}
      data-role={role}
      data-focused={ringed(focused, single, alone)}
      data-current={focused || undefined}
      data-ended={ended || undefined}
      data-captioned={motion.captioned || undefined}
      data-tile-id={tile.id}
      aria-label={tileName(tile, ended)}
      aria-hidden={hidden || undefined}
      inert={hidden}
    >
      <TileBody session={session} tile={tile} fidelity={fidelity} caption={focused} ended={endedHere} size={placement} />
      <button
        type="button"
        className="ct-hit"
        aria-label={controlsPlayback ? TILE_STRINGS.playPause : TILE_STRINGS.inspect(tile.name, tile.errors)}
        aria-pressed={controlsPlayback ? undefined : focused}
        onClick={onHit}
        onDoubleClick={onSpotlight}
      />
      {motion.showIdentity ? <TileLabel tile={tile} ended={endedHere} width={placement?.width} /> : null}
      {single ? null : <TileActions session={session} tile={tile} spotlit={role === 'spotlight'} alone={alone} commands={commands} />}
    </section>
  );
}

function TileBody({
  session,
  tile,
  fidelity,
  caption,
  ended,
  size,
}: {
  session: CompareSession;
  tile: CompareTile;
  fidelity: Fidelity;
  caption: boolean;
  ended: boolean;
  size: Placement | undefined;
}) {
  if (!tile.bundle) return <TileNotice busy={!tile.failure} text={tile.failure || TILE_STRINGS.loading} />;
  return (
    <TilePicture session={session} id={tile.id} bundle={tile.bundle} fidelity={fidelity} caption={caption} ended={ended} size={size} />
  );
}

/** A heavier frame in the tile's colour marks the focus wherever there is more than one tile on the stage. */
function ringed(focused: boolean, single: boolean, alone: boolean) {
  return (focused && !single && !alone) || undefined;
}

/**
 * The tile's caption row above its picture: the colour swatch and name on the left, the actions on the right, so every
 * tile names its run and nothing sits on the recorded page. The count of issues lives in the tile's accessible names
 * and the runs list.
 */
function TileLabel({ tile, ended, width }: { tile: CompareTile; ended: boolean; width: number | undefined }) {
  return (
    <footer className="ct-label" aria-hidden="true">
      <Identity tile={tile} swatchOnly={width !== undefined && nameIsMeaningless(tile.name, width)} />
      {ended ? <span className="ct-ended">{TILE_STRINGS.ended}</span> : null}
    </footer>
  );
}

function TileActions({
  session,
  tile,
  spotlit,
  alone,
  commands,
}: {
  session: CompareSession;
  tile: CompareTile;
  spotlit: boolean;
  alone: boolean;
  commands: TileCommands;
}) {
  const actions = useRef<HTMLDivElement>(null);
  useViewerPresenceMotion(actions, 'compare');
  const spotlightLabel = spotlit ? TILE_STRINGS.grid : TILE_STRINGS.spotlight;
  // why: the link carries the moment it is opened at, not the moment it was rendered at.
  const here = () => formatSeconds(Math.min(session.clock.ownTime(tile.id), tile.bundle?.meta.duration ?? 0));
  return (
    <div ref={actions} className="ct-actions" role="toolbar" aria-label={tile.label}>
      {alone ? null : (
        <Hint label={spotlightLabel} side="bottom">
          <button
            type="button"
            className="ct-action"
            aria-label={spotlightLabel}
            data-testid="tile-spotlight"
            onClick={() => commands.onSpotlight(tile.id)}
          >
            <AnimatedIcon name={spotlit ? 'minimize' : 'maximize'} />
          </button>
        </Hint>
      )}
      <Hint label={TILE_STRINGS.open} side="bottom">
        <a
          className="ct-action"
          href={commands.href(tile.id, '0.0')}
          target="_blank"
          rel="noopener"
          aria-label={TILE_STRINGS.open}
          onClick={(event) => {
            event.preventDefault();
            window.open(commands.href(tile.id, here()), '_blank', 'noopener');
          }}
        >
          <AnimatedIcon name="arrow-up-right" />
        </a>
      </Hint>
      {commands.onHide ? (
        <Hint label={`Hide ${tile.name}`} side="bottom">
          <button
            type="button"
            className="ct-action"
            data-hide=""
            aria-label={`Hide ${tile.name}`}
            onClick={() => commands.onHide?.(tile.id)}
          >
            <AnimatedIcon name="eye-off" />
          </button>
        </Hint>
      ) : null}
      {commands.onRemove && tile.removable ? (
        <Hint label={TILE_STRINGS.remove} side="bottom">
          <button
            type="button"
            className="ct-action"
            aria-label={TILE_STRINGS.remove}
            data-testid="tile-remove"
            onClick={() => commands.onRemove?.(tile.id)}
          >
            <AnimatedIcon name="x" />
          </button>
        </Hint>
      ) : null}
    </div>
  );
}

function TileNotice({ busy, text }: { busy: boolean; text: string }) {
  return (
    <div className="ct-pending" aria-busy={busy}>
      <p role={busy ? undefined : 'alert'}>{text}</p>
    </div>
  );
}

/**
 * The tile's recorded page, with its own step captions when they are on, so every compared run says where it is. The
 * focused tile's caption is the viewer's (renamed steps, renaming); the others read their own recording's steps.
 */
function TilePicture({
  session,
  id,
  bundle,
  fidelity,
  caption,
  ended,
  size,
}: {
  session: CompareSession;
  id: string;
  bundle: ReplayBundle;
  fidelity: Fidelity;
  caption: boolean;
  ended: boolean;
  size: Pick<Placement, 'width' | 'height'> | undefined;
}) {
  const controller = session.controller({ id, bundle });
  const { stage, failure, painted } = useTilePlayer({ session, id, controller, fidelity, size });
  useOpacityMotion(stage, ended ? 0.55 : 1);
  const cover = useTileCoverMotion(painted);
  const [poster] = useState(() => {
    const hinted = caption ? freshPoster() : undefined;
    const path = `replays/${encodeURIComponent(bundle.meta.id)}/`;
    return hinted?.includes(`/${path}`) ? hinted : apiUrl(`${path}poster?v=3`);
  });
  const { captions, steps, editCaptions } = useViewer();
  const shown = caption ? steps : bundle.steps;
  if (failure) return <TileNotice busy={false} text={TILE_STRINGS.unavailable(failure)} />;
  return (
    <div ref={stage} className="ct-picture" data-fidelity={fidelity}>
      <div className="ct-host player-host" inert />
      <img ref={cover} className="ct-cover" src={poster} alt="" aria-hidden="true" />
      {captions && shown.length > 0 && !editCaptions ? (
        caption ? (
          <StepCaption />
        ) : (
          <PlayerContext.Provider value={session.playerFor({ id, bundle })}>
            <StepCaption recording={{ steps: bundle.steps, duration: controller.duration, pointer: controller.pointerTrack() }} />
          </PlayerContext.Provider>
        )
      ) : null}
    </div>
  );
}
