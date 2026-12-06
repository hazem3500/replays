import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { formatClock } from '../../shared/replay.ts';
import { useViewer } from './context.ts';
import { clearLinkedFocus, setLinkedFocus, useLinkedNearest } from './linked-focus.ts';
import type { Beat, Story } from './story/narrate.ts';
import { shortPath, statusText } from './story/narrate.ts';
import type { StoryChapter } from './story/outline.ts';
import { leadIn, outline } from './story/outline.ts';

/** The failing beat's evidence: the request it sent, what the console said, the element it acted on, and ways to share it. */
function FailureDetail({ story }: { story: Story }) {
  const { copyBugReport, copyLink } = useViewer();
  const cause = story.cause;
  if (!cause) return null;
  return (
    <div className="story-detail">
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
      <div className="story-actions">
        {copyBugReport ? (
          <button type="button" className="story-action" onClick={copyBugReport}>
            <AnimatedIcon name="copy" aria-hidden="true" />
            <span className="story-action-label">Copy report</span>
          </button>
        ) : null}
        <button
          type="button"
          className="story-action"
          onClick={() => copyLink(cause.failure.at)}
          aria-label={`Copy link at ${formatClock(cause.failure.at)}`}
        >
          <AnimatedIcon name="link" aria-hidden="true" />
          <span className="story-action-label">Copy link</span>
        </button>
      </div>
    </div>
  );
}

/** Beats are seconds apart, so the scrubber lights the one it is near from further away than a list row. */
const BEAT_WINDOW_MS = 1500;

function BeatRow({ beat, number, story, linked }: { beat: Beat; number: number; story: Story; linked: boolean }) {
  const { goToStep, jumpToError, steps } = useViewer();
  const failure = story.cause?.failure;
  const open = () => (beat.failing && failure ? jumpToError(failure) : beat.step !== undefined && goToStep(beat.step));
  const selector = beat.step === undefined ? undefined : steps[beat.step]?.selector;
  const point = () => setLinkedFocus({ at: beat.at, source: 'beat', ...(selector ? { selector } : {}) });
  return (
    <li className="story-beat" data-failing={beat.failing || undefined} data-linked={linked || undefined}>
      <button
        type="button"
        className="story-beat-row"
        onClick={open}
        onPointerEnter={point}
        onPointerLeave={() => clearLinkedFocus('beat')}
        onFocus={point}
        onBlur={() => clearLinkedFocus('beat')}
      >
        <span className="story-beat-number" aria-hidden="true">
          {beat.failing ? '!' : number}
        </span>
        <span className="story-beat-text">{beat.text}</span>
        <time className="story-beat-time">{formatClock(beat.at)}</time>
      </button>
      {beat.failing ? <FailureDetail story={story} /> : null}
    </li>
  );
}

/** The beats of one page; `numbers` holds each beat's place in the whole run (the failing beat has none). */
function Beats({ beats, numbers, story }: { beats: readonly Beat[]; numbers: ReadonlyMap<Beat, number>; story: Story }) {
  const linked = useLinkedNearest(
    beats.map((beat) => beat.at),
    BEAT_WINDOW_MS,
    'beat',
  );
  return (
    <ol className="story-beats">
      {beats.map((beat, index) => (
        <BeatRow
          key={`${beat.at}-${beat.step ?? 'failure'}`}
          beat={beat}
          number={numbers.get(beat) ?? 0}
          story={story}
          linked={index === linked}
        />
      ))}
    </ol>
  );
}

/**
 * The run page by page: pages before the failure fold to one line that opens on a click, the failing page lists its
 * beats with the failing one open. A passing run with one page lists it.
 */
export function StoryChapters({ parts, story }: { parts: readonly StoryChapter[]; story: Story }) {
  let count = 0;
  const numbers = new Map(story.beats.map((beat) => [beat, beat.failing ? 0 : ++count] as const));
  const single = parts.length === 1;
  return (
    <ol className="story-parts">
      {parts.map((part) =>
        part.failing || single ? (
          <li key={`${part.name}-${part.start}`} className="story-part" data-open="">
            <p className="story-chapter">{part.name}</p>
            <Beats beats={part.beats} numbers={numbers} story={story} />
          </li>
        ) : (
          <li key={`${part.name}-${part.start}`} className="story-part">
            <details className="story-part-fold">
              <summary className="story-part-row">
                <AnimatedIcon name="chevron-right" className="story-part-chevron" aria-hidden="true" />
                <span className="story-part-text">
                  <span className="story-part-name">{part.name}</span>
                  <span className="story-part-summary">{part.summary}</span>
                </span>
                <time className="story-beat-time">{formatClock(part.start)}</time>
              </summary>
              <Beats beats={part.beats} numbers={numbers} story={story} />
            </details>
          </li>
        ),
      )}
    </ol>
  );
}

/** The compact card under the transport: the pages and beats just before the failure, then the failing beat open. */
export function FailingBeat({ story }: { story: Story }) {
  const parts = leadIn(outline(story));
  if (!parts.length) return null;
  return <StoryChapters parts={parts} story={story} />;
}
