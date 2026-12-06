import { useRef } from 'react';

import { useRevealFailingBeat } from '../hooks/use-reveal-failing-beat.ts';
import { formatClock } from '../../shared/replay.ts';
import { useViewer } from './context.ts';
import type { Story } from './story/narrate.ts';
import { narrative, outline } from './story/outline.ts';
import { FailingBeat, StoryChapters } from './StoryBeats.tsx';

import './story-card.css';

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/** "Written from 18 steps, 8 requests and 2 console lines. No AI." */
function provenance({ steps, requests, console }: Story['counts']) {
  return `Written from ${count(steps, 'step', 'steps')}, ${count(requests, 'request', 'requests')} and ${count(console, 'console line', 'console lines')}. No AI.`;
}

/** "Failed at step 4 of 12, 0:07.2": the same step words as the home list's error line. */
function eyebrow(story: Story) {
  const failure = story.cause?.failure;
  if (!failure) return 'Passed';
  const step = story.failedStep ? `step ${story.failedStep} of ${story.counts.steps}, ` : '';
  return `Failed at ${step}${formatClock(failure.at)}`;
}

export type StoryLayout = 'column' | 'compact' | 'panel';

/**
 * The run as a short story: a headline that says what broke and why, the pages that led there with the failing beat
 * open, and ways to share it. Built from steps, requests and console lines only. `column`: beside the player on wide
 * screens. `compact`: the headline and the failing beat under the transport. `panel`: the phone's Story tab.
 */
export function StoryCard({ layout = 'column' }: { layout?: StoryLayout }) {
  const { story } = useViewer();
  const scroller = useRef<HTMLDivElement>(null);
  const failure = story?.cause?.failure;
  useRevealFailingBeat(scroller, failure?.at);
  if (!story) return null;
  const told = layout === 'compact' ? undefined : narrative(story);
  // why: on a phone the failing beat must fit under the headline, so the paragraph follows the beats there.
  const paragraph = told ? <p className="story-narrative">{told}</p> : null;
  const headingId = `story-headline-${layout}`;
  return (
    <aside
      className="story-card"
      data-failed={story.failed || undefined}
      data-layout={layout}
      aria-labelledby={headingId}
      data-testid="story-card"
    >
      <header className="story-head">
        <p className="story-eyebrow">{eyebrow(story)}</p>
        <h2 id={headingId} className="story-headline">
          {story.headline}
        </h2>
        {layout === 'column' ? paragraph : null}
      </header>
      <div ref={scroller} className="story-scroll">
        {layout === 'compact' ? <FailingBeat story={story} /> : <StoryChapters parts={outline(story)} story={story} />}
        {story.tail && layout !== 'compact' ? <p className="story-tail">{story.tail}</p> : null}
        {layout === 'panel' ? paragraph : null}
        {layout === 'compact' ? null : <p className="story-provenance">{provenance(story.counts)}</p>}
      </div>
    </aside>
  );
}
