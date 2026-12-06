import { useRef } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { useRevealFailingBeat } from '../hooks/use-reveal-failing-beat.ts';
import { formatClock } from '../../shared/replay.ts';
import { useViewer } from './context.ts';
import type { Beat, Story } from './story/narrate.ts';
import { shortPath, statusText } from './story/narrate.ts';

import './story-card.css';

/** "Written from 18 steps, 9 requests and 2 console lines. No AI." */
const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

function provenance({ steps, requests, console }: Story['counts']) {
  return `Written from ${count(steps, 'step', 'steps')}, ${count(requests, 'request', 'requests')} and ${count(console, 'console line', 'console lines')}. No AI.`;
}

/** The failing beat's evidence: the request it sent, what the console said, and the element it acted on. */
function FailureRows({ story }: { story: Story }) {
  const cause = story.cause;
  if (!cause) return null;
  return (
    <dl className="story-evidence">
      {cause.request ? (
        <div>
          <dt>Request</dt>
          <dd>
            <code>
              {cause.request.method} {shortPath(cause.request.url)}
            </code>{' '}
            <span className="story-status">{statusText(cause.request)}</span>
          </dd>
        </div>
      ) : null}
      {cause.console ? (
        <div>
          <dt>Console</dt>
          <dd>{cause.console.message}</dd>
        </div>
      ) : null}
      {!cause.request && !cause.console ? (
        <div>
          <dt>Failure</dt>
          <dd>{cause.failure.label}</dd>
        </div>
      ) : null}
      {cause.step?.value.selector ? (
        <div>
          <dt>Target</dt>
          <dd>
            <code>{cause.step.value.selector}</code>
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

function BeatRow({ beat, number, story }: { beat: Beat; number: number; story: Story }) {
  const { goToStep, jumpToError } = useViewer();
  const failure = story.cause?.failure;
  const open = () =>
    beat.failing && failure && beat.step === undefined ? jumpToError(failure) : beat.step !== undefined && goToStep(beat.step);
  return (
    <li className="story-beat" data-failing={beat.failing || undefined}>
      {beat.chapter ? <p className="story-chapter">{beat.chapter}</p> : null}
      <button type="button" className="story-beat-row" onClick={open}>
        <span className="story-beat-number" aria-hidden="true">
          {beat.failing ? '!' : number}
        </span>
        <span className="story-beat-text">{beat.text}</span>
        <time className="story-beat-time">{formatClock(beat.at)}</time>
      </button>
      {beat.failing ? <FailureRows story={story} /> : null}
    </li>
  );
}

/**
 * The run as a short story: a headline that says what broke and where, the beats that led there on a numbered rail
 * with the failing one open, and ways to share it. Built from steps, requests and console lines only. `folded`: one
 * line that opens on a tap (phones).
 */
export function StoryCard({ compact = false, folded = false }: { compact?: boolean; folded?: boolean }) {
  const { story, copyBugReport, copyLink } = useViewer();
  const scroller = useRef<HTMLDivElement>(null);
  const failure = story?.cause?.failure;
  useRevealFailingBeat(scroller, failure?.at);
  if (!story) return null;
  const beats = compact ? story.beats.filter((beat) => beat.failing) : story.beats;
  // invariant: the failing beat has no number of its own; numbered beats count only the steps before and after it.
  const numbers = beats.map((_, index) => beats.slice(0, index + 1).filter((beat) => !beat.failing).length);
  const head = (
    <header className="story-head">
      <p className="story-eyebrow">{failure ? `Failed at ${formatClock(failure.at)}` : 'Passed'}</p>
      <h2 className="story-headline">{story.headline}</h2>
    </header>
  );
  const body = (
    <>
      <div ref={scroller} className="story-scroll">
        {beats.length ? (
          <ol className="story-beats">
            {beats.map((beat, index) => (
              <BeatRow key={`${beat.at}-${beat.step ?? 'failure'}`} beat={beat} number={numbers[index] ?? 0} story={story} />
            ))}
          </ol>
        ) : null}
        {story.tail && !compact ? <p className="story-tail">{story.tail}</p> : null}
      </div>
      <div className="story-actions">
        {copyBugReport ? (
          <button type="button" className="story-action" onClick={copyBugReport}>
            <AnimatedIcon name="copy" aria-hidden="true" />
            Copy bug report
          </button>
        ) : null}
        {failure ? (
          <button type="button" className="story-action" onClick={() => copyLink(failure.at)}>
            <AnimatedIcon name="link" aria-hidden="true" />
            Copy link at {formatClock(failure.at)}
          </button>
        ) : null}
      </div>
      <p className="story-provenance">{provenance(story.counts)}</p>
    </>
  );
  return (
    <aside
      className="story-card"
      data-failed={story.failed || undefined}
      data-compact={compact || undefined}
      data-folded={folded || undefined}
      aria-label="What happened"
      data-testid="story-card"
    >
      {folded ? (
        // why: the phone shell never scrolls, so the story starts as one line and opens on a tap; the panel keeps its rows.
        <details className="story-fold">
          <summary className="story-summary">
            {head}
            <AnimatedIcon name="chevron-down" className="story-summary-chevron" aria-hidden="true" />
          </summary>
          <div className="story-fold-body">{body}</div>
        </details>
      ) : (
        <>
          {head}
          {body}
        </>
      )}
    </aside>
  );
}
