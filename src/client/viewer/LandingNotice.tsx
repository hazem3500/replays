import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { useFailureTarget } from '../hooks/use-failure-target.ts';
import { useLandingNotice } from '../hooks/use-landing-notice.ts';
import { usePlayer } from '../player.ts';
import { useViewer } from './context.ts';
import './story-card.css';

/** "1.5 s": the lead in seconds, one decimal only when it has one. */
function seconds(ms: number) {
  const value = Math.round(ms / 100) / 10;
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1)} s`;
}

/**
 * A failed run opened at its failure: outlines what the failing step acted on, and says where the run opened with a
 * way back to its start. Renders nothing for a run that opened anywhere else.
 */
export function LandingNotice() {
  const player = usePlayer();
  const { landing, story } = useViewer();
  const step = story?.cause?.step?.value;
  useFailureTarget(
    player,
    landing && step?.selector ? { selector: step.selector, at: step.at, from: landing.at, failureAt: landing.failure.at } : undefined,
  );
  const notice = useLandingNotice(player, Boolean(landing && landing.at > 0));
  if (!landing || !notice.open) return null;
  const playFromStart = () => {
    player.seek(0);
    document.querySelector<HTMLElement>('.transport .play-button')?.focus();
  };
  return (
    <div
      className="landing-notice"
      role="status"
      data-testid="landing-notice"
      onAnimationEnd={(event) => {
        if (event.animationName.includes('-out')) notice.close();
      }}
    >
      <span className="landing-notice-text">Opened {seconds(landing.failure.at - landing.at)} before it broke</span>
      <button type="button" className="landing-notice-action" onClick={playFromStart}>
        <AnimatedIcon name="rotate-ccw" />
        Play from start
      </button>
    </div>
  );
}
