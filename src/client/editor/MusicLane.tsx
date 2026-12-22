import { MusicIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { type RefObject, useState } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { IconButton } from '@/components/icon-button.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover.tsx';
import type { EditTimeline } from '../../shared/edit-timeline.ts';
import type { ReplayEdits } from '../../shared/edits.ts';
import { type MusicTrack, musicVolume, type ReplayMusic } from '../../shared/music.ts';
import { useReplayMusic } from '../hooks/use-replay-music.ts';
import { musicTracksQuery, musicTrackUrl } from '../data/music.ts';
import { configQuery } from '../queries.ts';
import { usePlayer } from '../player.ts';
import { musicLabel, MusicPicker } from './MusicPicker.tsx';
import { Lane } from './TimelineRegion.tsx';

export interface MusicEditing {
  tracks: readonly MusicTrack[];
  music: ReplayMusic | undefined;
  /** `undefined` removes the music. */
  onChange: (music: ReplayMusic | undefined, merge: boolean) => void;
}

/**
 * The editor's music state: the host's library, the replay's track (`music`), and whether the picker is open. `present`
 * reads the newest edits at the moment of a change, so it never writes over one made a moment earlier.
 * `offered`: there is something to pick or show.
 */
export function useMusicEditing(
  music: ReplayMusic | undefined,
  present: () => ReplayEdits,
  change: (edits: ReplayEdits, select?: undefined, merge?: boolean) => void,
) {
  const [open, setOpen] = useState(false);
  const { data: config } = useQuery(configQuery);
  const { data: tracks = [] } = useQuery({ ...musicTracksQuery(), enabled: config?.music === true });
  const onChange = (next: ReplayMusic | undefined, merge: boolean) => {
    const { music: _previous, ...rest } = present();
    change(next ? { ...rest, music: next } : rest, undefined, merge);
    if (!next) setOpen(false);
  };
  return { tracks, music, onChange, open, setOpen, offered: tracks.length > 0 || Boolean(music) };
}

/** Removes the music; shown only while there is some. */
export function RemoveMusic({ onRemove, className }: { onRemove: () => void; className?: string }) {
  return (
    <IconButton label="Remove music" className={className} onClick={onRemove} data-testid="music-remove">
      <AnimatedIcon name="trash-2" />
    </IconButton>
  );
}

/**
 * Music on the desktop timeline: one slim lane under the effects holding a single strip across the whole video, since
 * the track always runs start to end. The strip names the track and its volume and opens the picker over itself.
 */
export function MusicLane({
  tracks,
  music,
  onChange,
  open,
  onOpenChange,
  container,
}: MusicEditing & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The editor shell: the picker mounts inside it, so the editor's own styles apply. */
  container: RefObject<HTMLElement | null>;
}) {
  return (
    <Lane name="Music: one track under the whole video" kind="music" icon={<MusicIcon />} reveal={open}>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="tl-music"
              aria-label={`Music: ${musicLabel(tracks, music)}`}
              data-empty={music ? undefined : ''}
              data-testid="music-strip"
            />
          }
        >
          <span className="tl-music-label">{musicLabel(tracks, music)}</span>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          portalContainer={container}
          className="music-popover w-80 gap-2 p-2"
          aria-label="Music"
          // why: with a track chosen the first control is Remove; opening must not put the keyboard on it.
          initialFocus={() => container.current?.querySelector<HTMLElement>('.music-popover .music-choose[aria-pressed="true"]') ?? true}
        >
          <header className="music-popover-head">
            <PopoverTitle className="m-0">Music</PopoverTitle>
            {music ? <RemoveMusic onRemove={() => onChange(undefined, false)} /> : null}
          </header>
          <MusicPicker tracks={tracks} music={music} onChange={onChange} />
        </PopoverContent>
      </Popover>
    </Lane>
  );
}

/** The phone's music sheet: the same picker under the sheet's usual header (title, remove, Done). */
export function MusicPanel({ tracks, music, onChange, onDone }: MusicEditing & { onDone: () => void }) {
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- why: Escape bubbles from the picker's controls; the section is not a focus target.
    <section
      className="editor-context-panel"
      aria-label="Music properties"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onDone();
      }}
    >
      <header>
        <h2 tabIndex={-1}>Music</h2>
        {music ? <RemoveMusic className="inspector-header-action" onRemove={() => onChange(undefined, false)} /> : null}
        <Button variant="ghost" onClick={onDone} data-testid="mobile-object-done">
          Done
        </Button>
      </header>
      <MusicPicker tracks={tracks} music={music} onChange={onChange} />
    </section>
  );
}

/** Music on the phone timeline: one quiet line under the lanes that opens the music sheet. */
export function PhoneMusicStrip({ tracks, music, onOpen }: Pick<MusicEditing, 'tracks' | 'music'> & { onOpen: () => void }) {
  return (
    <button type="button" className="phone-music" onClick={onOpen} data-testid="music-strip">
      <MusicIcon aria-hidden="true" />
      <span className="tl-music-label">{musicLabel(tracks, music)}</span>
    </button>
  );
}

/**
 * The chosen track under the editor's preview, on the edited timeline: it keeps real time through cuts and speed-ups,
 * loops, and fades out where the finished video ends, as the export does.
 */
export function EditorMusicSound({ music, timeline }: { music: ReplayMusic; timeline: EditTimeline }) {
  const player = usePlayer();
  const audio = useReplayMusic(player, {
    clock: { outputMs: timeline.duration, outputAt: (ms) => timeline.toEdited(ms) },
    volume: musicVolume(music),
    muted: false,
    always: true,
  });
  // oxlint-disable-next-line jsx-a11y/media-has-caption -- why: instrumental background music has nothing to caption.
  return <audio ref={audio} src={musicTrackUrl(music.track)} loop preload="auto" data-testid="replay-music" />;
}
