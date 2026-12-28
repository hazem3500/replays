import { IconSwap } from '../components/icon-swap.tsx';
import { PlaySpinner } from '../components/play-spinner.tsx';
import { MotionLabel } from '../components/entry-motion.tsx';
import { useId } from 'react';
import { AnimatedIcon } from '@/components/animated-icon.tsx';

import { formatClock } from '../../shared/replay.ts';
import { usePlayer, usePlayerState, usePlayhead } from '../player.ts';
import { activeStepIndex } from '../timeline.ts';

import { Hint, IconButton } from '@/components/icon-button.tsx';
import { shortcutLabel } from '../shortcuts.ts';
import { Button } from '@/components/ui/button.tsx';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover.tsx';
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@/components/ui/slider.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import { useViewer } from './context.ts';
import { bandAt, type FrameBand, nearestBand } from './performance/frames.ts';
import { Scrubber } from './Scrubber.tsx';
import { APP_PLAYBACK_SPEEDS } from './playback-speeds.ts';
import { useAppPlaybackSpeed } from '../hooks/use-app-playback-speed.ts';
import { CaptionControls } from './CaptionControls.tsx';
import { FullscreenButton } from './FullscreenButton.tsx';
import { MusicControl } from './MusicControl.tsx';
import { playPauseWithSound } from '../playback/sound-consent.ts';
import { useFullscreenPopover } from '../hooks/use-fullscreen-popover.ts';

export { activeStepIndex };

export { PlayerStage } from './PlayerStage.tsx';

const NO_FRAMES: readonly FrameBand[] = [];

/**
 * One quiet row, like QuickTime: play, elapsed (the duration in its hint), the
 * scrubber (steps are its chapters), step captions and a
 * "More" menu for speed and skip-inactive. Secondary controls rest at reduced
 * emphasis and come up on hover or keyboard navigation. Narrow players (and fingers) give
 * the scrubber its own row above the controls.
 */
export function Transport() {
  const { steps, errors, editCaptions, music } = useViewer();
  const captions = steps.length > 0 || editCaptions ? <CaptionControls edited={editCaptions === true} /> : null;
  return (
    <div className="transport" role="group" aria-label="Playback controls">
      <PlayButton />
      <div className="transport-readouts">
        <TimeReadout />
        <FpsReadout />
      </div>
      <Scrubber steps={steps} errors={errors} />
      {music ? (
        <div className="flex items-center gap-1 [grid-area:captions]">
          <MusicControl key={music.track} music={music} />
          {captions}
        </div>
      ) : (
        captions
      )}
      <PlaybackOptions />
      <span className="fullscreen-exit">
        <FullscreenButton />
      </span>
    </div>
  );
}

function PlayButton() {
  const player = usePlayer();
  const { status, starting } = usePlayerState();
  const label = starting ? 'Cancel play' : status === 'playing' ? 'Pause' : status === 'ended' ? 'Replay from start' : 'Play';
  return (
    <IconButton
      label={label}
      shortcut={shortcutLabel('play-pause')}
      tooltipAlign="start"
      className="play-button text-foreground"
      aria-busy={starting || undefined}
      onClick={() => playPauseWithSound(player)}
    >
      {starting ? (
        <PlaySpinner />
      ) : (
        <IconSwap state={status === 'playing' ? 'b' : 'a'}>
          {status === 'ended' ? (
            <AnimatedIcon name="rotate-ccw" className="icon-a" />
          ) : (
            <AnimatedIcon name="play" className="icon-a filled-icon" trigger="state" play={status === 'playing' ? false : status} />
          )}
          <AnimatedIcon name="pause" className="icon-b filled-icon" trigger="state" play={status === 'playing' ? 'playing' : false} />
        </IconSwap>
      )}
    </IconButton>
  );
}

function TimeReadout() {
  const player = usePlayer();
  // A string selector: the clock shows tenths, so this renders ~10 times a second, not every frame.
  const clock = usePlayhead((time) => formatClock(time));
  // The total lives in a hint (and in Replay details); the row itself only counts up.
  return (
    <Hint label={`Duration ${formatClock(player.duration)}`} align="start">
      <span className="transport-time" data-testid="elapsed">
        <strong data-testid="playhead">{clock}</strong>
      </span>
    </Hint>
  );
}

function fpsHint(band: FrameBand) {
  return `About ${Math.round(band.fps)} frames per second this second; about ${band.dropped} missed against 60 Hz`;
}

/** Frame rate at the playhead, for performance-focused replays: from the recorded one-second samples, never made up. */
function FpsReadout() {
  const { performanceFocused, frames = NO_FRAMES } = useViewer();
  const band = usePlayhead((time) => bandAt(frames, time) ?? nearestBand(frames, time));
  if (!performanceFocused || !frames.length || !band) return null;
  return (
    <Hint label={fpsHint(band)} align="start">
      <span className="transport-fps" data-testid="fps-readout" data-verdict={band.verdict}>
        <i aria-hidden="true" />
        <strong>{Math.round(band.fps)}</strong> FPS
      </span>
    </Hint>
  );
}

/**
 * Playback options: a discrete speed slider and a skip-inactive switch in one compact popover.
 * Shift- or Alt-click on the trigger
 * cycles the speed without opening.
 */
/** The widest rate label reserves a stable width for the speed button. */
const WIDEST_SPEED = APP_PLAYBACK_SPEEDS.reduce((widest, speed) => (String(speed).length > String(widest).length ? speed : widest));

function PlaybackOptions() {
  const rateId = useId();
  const player = usePlayer();
  const { speed: recordedSpeed, skipInactive } = usePlayerState();
  const speed = useAppPlaybackSpeed(player, recordedSpeed);
  const { open, setOpen, portalContainer } = useFullscreenPopover();
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        const event = details.event as MouseEvent | undefined;
        if (next && (event?.shiftKey || event?.altKey)) {
          player.setSpeed(APP_PLAYBACK_SPEEDS[(APP_PLAYBACK_SPEEDS.indexOf(speed) + 1) % APP_PLAYBACK_SPEEDS.length]!);
          return;
        }
        setOpen(next);
      }}
    >
      <Hint
        label="Playback speed and skip inactive parts"
        shortcut={`${shortcutLabel('speed-down')} ${shortcutLabel('speed-up')}`}
        align="end"
      >
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              // Stable width and symmetric insets keep every rate centred as it changes.
              className="playback-options h-7 rounded-md px-2"
              data-speed-changed={speed === 1 ? undefined : ''}
              aria-label={`Playback: ${speed}× speed, skip inactive ${skipInactive ? 'on' : 'off'}`}
            />
          }
        >
          <span className="playback-speed-box">
            <span className="playback-speed-sizer" aria-hidden="true">
              {WIDEST_SPEED}×
            </span>
            <MotionLabel key={speed} kind="number" className="playback-speed number-pop" data-testid="speed-tag">
              {speed}×
            </MotionLabel>
          </span>
        </PopoverTrigger>
      </Hint>
      <PopoverContent
        side="top"
        align="end"
        portalContainer={portalContainer}
        className="playback-menu w-64 gap-3 p-3"
        aria-label="Playback"
        onKeyDown={(event) => {
          // Slider arrows, Home/End and switch Space belong to these controls, not replay shortcuts.
          if (event.key !== 'Escape') event.stopPropagation();
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <PopoverTitle className="m-0 text-xs">Playback speed</PopoverTitle>
          <output htmlFor={rateId} className="playback-rate-value">
            {speed}×
          </output>
        </div>
        <Slider
          min={0}
          max={APP_PLAYBACK_SPEEDS.length - 1}
          step={1}
          value={APP_PLAYBACK_SPEEDS.indexOf(speed)}
          onValueChange={(value) => player.setSpeed(APP_PLAYBACK_SPEEDS[value]!)}
          className="playback-rate-slider"
        >
          <SliderControl>
            <SliderTrack>
              <SliderIndicator />
              <SliderThumb id={rateId} aria-label="Playback speed" getAriaValueText={(value) => `${APP_PLAYBACK_SPEEDS[Number(value)]}×`} />
            </SliderTrack>
          </SliderControl>
        </Slider>
        <div className="playback-rate-labels" aria-label="Speed presets">
          {([0.5, 1, 2, 4] as const).map((preset) => (
            <Button
              key={preset}
              variant={speed === preset ? 'secondary' : 'ghost'}
              size="sm"
              className="flex-1 tabular-nums"
              aria-label={`Set playback speed to ${preset}×`}
              aria-pressed={speed === preset}
              onClick={() => player.setSpeed(preset)}
            >
              {preset}×
            </Button>
          ))}
        </div>
        <SkipInactiveSwitch id={`${rateId}-skip`} />
      </PopoverContent>
    </Popover>
  );
}

/** "Skip inactive parts", left out when the playback cannot skip (compared recordings share one ruler). */
function SkipInactiveSwitch({ id }: { id: string }) {
  const player = usePlayer();
  const { skipInactive } = usePlayerState();
  if (player.canSkipInactive === false) return null;
  return (
    <div className="playback-skip">
      <label id={`${id}-label`} htmlFor={id}>
        Skip inactive parts
      </label>
      <Switch
        id={id}
        nativeButton
        render={<button type="button" />}
        aria-labelledby={`${id}-label`}
        checked={skipInactive}
        onCheckedChange={(checked) => player.setSkipInactive(checked)}
      />
    </div>
  );
}
