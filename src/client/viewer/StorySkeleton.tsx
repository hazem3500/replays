import './story-card.css';

/** The story column while loading: where the headline and the failing beat land, without stand-in beat rows. */
export function StorySkeleton() {
  return (
    <div className="story-card sk-story" aria-hidden="true">
      <span className="skeleton skeleton-thin sk-story-eyebrow" />
      <span className="skeleton sk-story-line" />
      <span className="skeleton sk-story-line" data-short="" />
      <span className="sk-story-beat" />
    </div>
  );
}
