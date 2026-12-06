/** The list's stand-in while it loads: six rows in the real geometry. In the main bundle, so it shows before the index's code arrives. */
export function FeedSkeleton({ view }: { view: 'list' | 'grid' }) {
  return (
    <ul className="feed-list feed-skeleton" data-view={view} aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((row) => (
        <li key={row} className="feed-item" data-view={view}>
          <span className={`poster poster-${view === 'grid' ? 'card' : 'row'}`} />
          <div className="feed-body">
            <span className="skeleton" style={{ width: `${70 - row * 6}%` }} />
            <span className="skeleton skeleton-thin" style={{ width: '40%' }} />
            <span className="skeleton mini-timeline-skeleton" />
          </div>
        </li>
      ))}
    </ul>
  );
}
