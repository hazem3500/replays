import './story-card.css';

/**
 * The story column while loading: where the headline lands and, only for a run the opening card knew had failed, where
 * its failing beat lands. Without that knowledge the column stays neutral, so a passing run never flashes a red block.
 */
export function StorySkeleton({ failed }: { failed?: boolean | undefined }) {
  return (
    <div className="story-card sk-story" aria-hidden="true">
      <span className="skeleton skeleton-thin sk-story-eyebrow" />
      <span className="skeleton sk-story-line" />
      <span className="skeleton sk-story-line" data-short="" />
      {failed ? <span className="sk-story-beat" /> : null}
    </div>
  );
}
