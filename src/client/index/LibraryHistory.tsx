import { useId, useState } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';

import type { LibraryEntry } from '../../shared/library-page.ts';
import { formatRelative } from '../format.ts';
import { replayHref, suiteHref } from '../routing/links.ts';

export function LibraryHistory({ history, status }: { history: NonNullable<LibraryEntry['history']>; status: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(10);
  const count = history.recordings;
  const label = count > 0 ? `${count} ${count === 1 ? 'recording' : 'recordings'}` : `${history.older.length + 1} suites`;
  return (
    <div className="library-history">
      <button
        type="button"
        className="library-history-toggle"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <AnimatedIcon name="chevron-down" />
        {label}
        <span className="library-history-latest">
          <span className="sr-only">Latest result </span>
          {status}
        </span>
      </button>
      {open ? (
        <div id={id} className="library-history-panel">
          <ul aria-label="Older recordings">
            {history.older.slice(0, shown).map((item) => (
              <li key={`${item.kind}:${item.id}`}>
                <a className="library-history-link" href={item.kind === 'suite' ? suiteHref(item.id) : replayHref(item.id)}>
                  <span className="truncate">{item.title}</span>
                  <span className="library-history-latest">
                    {item.status} · {formatRelative(item.at)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {shown < history.older.length ? (
            <button type="button" className="library-history-toggle" onClick={() => setShown(shown + 10)}>
              Show more recordings
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
