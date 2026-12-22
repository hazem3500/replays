import { CheckIcon } from 'lucide-react';
import { useRef } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { IconButton } from '@/components/icon-button.tsx';
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@/components/ui/slider.tsx';
import { type MusicTrack, musicVolume, type ReplayMusic } from '../../shared/music.ts';
import { IconSwap } from '../components/icon-swap.tsx';
import { useTrackAudition } from '../hooks/use-track-audition.ts';
import { usePlayer } from '../player.ts';
import { InspectorSection } from './InspectorParts.tsx';

/** A track's length as m:ss. */
function trackLength(ms: number | undefined) {
  if (!ms || ms <= 0) return;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const percent = (music: ReplayMusic | undefined) => Math.round(musicVolume(music) * 100);

/** What the timeline strip and the phone's music button say: the chosen track and its volume. */
export function musicLabel(tracks: readonly MusicTrack[], music: ReplayMusic | undefined) {
  if (!music) return 'Choose a track';
  const title = tracks.find((track) => track.id === music.track)?.title ?? 'Track unavailable';
  return `${title} · ${percent(music)}%`;
}

/**
 * The whole of music editing: listen to a track, choose it, set one volume. One track per replay; it loops to the
 * video's length and fades out by itself, so there is nothing to place or trim. `onChange`'s `merge` folds a volume
 * drag into one undo step.
 */
export function MusicPicker({
  tracks,
  music,
  onChange,
}: {
  tracks: readonly MusicTrack[];
  music: ReplayMusic | undefined;
  onChange: (music: ReplayMusic, merge: boolean) => void;
}) {
  const player = usePlayer();
  const audition = useTrackAudition(player, musicVolume(music));
  const gesture = useRef(false);
  const missing = music !== undefined && !tracks.some((track) => track.id === music.track);
  return (
    <div className="music-picker" data-testid="music-picker">
      {missing ? (
        <p className="music-note" role="status" data-testid="music-missing">
          This track is no longer in the library, so the video plays without it. Choose another, or remove the music.
        </p>
      ) : null}
      <ul className="music-tracks" aria-label="Tracks">
        {tracks.map((track) => {
          const chosen = music?.track === track.id;
          const sampling = audition.playing === track.id;
          const meta = [track.artist, trackLength(track.durationMs)].filter(Boolean).join(' · ');
          return (
            <li key={track.id} className="music-row" data-chosen={chosen || undefined}>
              <IconButton
                label={sampling ? `Stop ${track.title}` : `Listen to ${track.title}`}
                className="music-sample"
                aria-pressed={sampling}
                onClick={() => audition.toggle(track.id)}
                data-testid={`music-sample-${track.id}`}
              >
                <IconSwap state={sampling ? 'b' : 'a'}>
                  <AnimatedIcon name="play" className="icon-a filled-icon" trigger="state" play={sampling ? false : 'idle'} />
                  <AnimatedIcon name="pause" className="icon-b filled-icon" trigger="state" play={sampling ? 'playing' : false} />
                </IconSwap>
              </IconButton>
              <button
                type="button"
                className="music-choose"
                aria-pressed={chosen}
                onClick={() => onChange({ ...music, track: track.id }, false)}
                data-testid={`music-track-${track.id}`}
              >
                <span className="music-title">{track.title}</span>
                {meta ? <span className="music-meta">{meta}</span> : null}
                {chosen ? <CheckIcon className="music-check" aria-hidden="true" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {music ? (
        <InspectorSection
          label="Volume"
          labelId="music-volume-label"
          value={`${percent(music)}%`}
          hint="Loops to fit the video and fades out at the end."
        >
          <Slider
            className="inspector-slider"
            value={percent(music)}
            min={0}
            max={100}
            step={5}
            largeStep={20}
            data-testid="music-volume"
            onPointerDownCapture={() => {
              gesture.current = false;
            }}
            onKeyDownCapture={() => {
              gesture.current = false;
            }}
            onValueChange={(next) => {
              if (typeof next !== 'number') return;
              const merge = gesture.current;
              gesture.current = true;
              onChange({ ...music, volume: next / 100 }, merge);
            }}
          >
            <SliderControl>
              <SliderTrack>
                <SliderIndicator />
                <SliderThumb aria-labelledby="music-volume-label" getAriaValueText={(next) => `${Number(next)} percent`} />
              </SliderTrack>
            </SliderControl>
          </Slider>
        </InspectorSection>
      ) : (
        <p className="music-note">Choose a track. It loops to fit the video and fades out at the end.</p>
      )}
    </div>
  );
}
