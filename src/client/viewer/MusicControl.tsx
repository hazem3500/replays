import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { IconButton } from '@/components/icon-button.tsx';
import { musicVolume, type ReplayMusic } from '../../shared/music.ts';
import { IconSwap } from '../components/icon-swap.tsx';
import { useMusicMuted } from '../hooks/use-music-muted.ts';
import { useReplayMusic } from '../hooks/use-replay-music.ts';
import { useSoundAllowed } from '../hooks/use-sound-allowed.ts';
import { musicTrackUrl } from '../data/music.ts';
import { allowSound } from '../playback/sound-consent.ts';
import { usePlayer, usePlayerState } from '../player.ts';

/**
 * A replay's background music and its one control. The track follows the replay's own clock (the edited version's,
 * which is the exported video's at 1×) and sounds only once the person has pressed play themselves; the button mutes
 * it, and the mute is remembered for the next replay.
 */
export function MusicControl({ music }: { music: ReplayMusic }) {
  const player = usePlayer();
  const [muted, setMuted] = useMusicMuted();
  const allowed = useSoundAllowed(player);
  const audio = useReplayMusic(player, {
    clock: { outputMs: player.duration, outputAt: (time) => time },
    volume: musicVolume(music),
    muted,
  });
  const { status } = usePlayerState();
  // why: before the first play the music is only waiting for it, so the control shows what play will do, not "off".
  const silent = muted || (!allowed && status === 'playing');
  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- why: instrumental background music has nothing to caption. */}
      <audio ref={audio} src={musicTrackUrl(music.track)} loop preload="metadata" data-testid="replay-music" />
      <IconButton
        label={silent ? 'Turn music on' : 'Mute music'}
        className="music-switch h-7 w-7"
        aria-pressed={!silent}
        onClick={() => {
          // why: this press is the person asking for sound, so it counts as their own start.
          if (silent) allowSound(player);
          setMuted(!silent);
        }}
        data-testid="music-switch"
      >
        <IconSwap state={silent ? 'b' : 'a'}>
          <AnimatedIcon name="volume-2" className="icon-a" />
          <AnimatedIcon name="volume-x" className="icon-b" />
        </IconSwap>
      </IconButton>
    </>
  );
}
