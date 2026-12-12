import { ArrowRightIcon, MessageSquarePlusIcon, PauseIcon, PlayIcon } from 'lucide-react';
import { useRef } from 'react';

import { formatClock } from '../../../../shared/replay.ts';
import type { StoryCondition, StoryLeaf, StoryNode } from '../../../../shared/story.ts';
import { useStoryStill } from '../../../hooks/use-story-still.ts';
import { usePlayer, usePlayerState, usePlayhead } from '../../../player.ts';
import { guideWhere } from '../guide-step.ts';
import { Chart, Counter, Track } from './DataBlocks.tsx';
import { Inline } from './Inline.tsx';
import { type StoryScope, stepAt, targetTime, useStory } from './context.ts';

type Of<T extends StoryNode['type']> = Extract<StoryNode, { type: T }>;

/** A frame of the recording at a moment, drawn by the scrubber's preview; its time alone when it cannot be drawn. */
function Still({ block }: { block: Of<'still'> }) {
  const { source, go } = useStory();
  const host = useRef<HTMLSpanElement>(null);
  const drawn = useStoryStill(host, source, block.at);
  return (
    <figure className="st-still" data-drawn={drawn || undefined}>
      <button type="button" onClick={() => go({ at: block.at })} aria-label={`Go to ${formatClock(block.at)}`}>
        <span ref={host} className="st-still-frame" />
        <time className="st-still-time">{formatClock(block.at)}</time>
      </button>
      {block.caption ? <figcaption>{block.caption}</figcaption> : null}
    </figure>
  );
}

function Action({ block }: { block: Of<'action'> }) {
  const { go, note, steps } = useStory();
  const player = usePlayer();
  const { status } = usePlayerState();
  if (block.do === 'note' && !note) return null;
  const run = () => {
    if (block.do === 'note') note?.();
    else if (block.do === 'play') player.play();
    else if (block.do === 'pause') player.pause();
    else go(block.target);
  };
  const Icon =
    block.do === 'note' ? MessageSquarePlusIcon : block.do === 'play' ? (status === 'playing' ? PauseIcon : PlayIcon) : ArrowRightIcon;
  const at = targetTime(block.target, steps);
  const where = block.do ? undefined : guideWhere({ title: block.label, ...block.target }, at);
  return (
    <button type="button" className="st-action" onClick={run} data-testid="story-action">
      <span>{block.label}</span>
      {where ? <span className="st-action-where">{where}</span> : null}
      <Icon aria-hidden size={13} />
    </button>
  );
}

export function Leaf({ block }: { block: StoryLeaf }) {
  if (block.type === 'text')
    return (
      <p className="st-text">
        <Inline parts={block.inline} />
      </p>
    );
  if (block.type === 'still') return <Still block={block} />;
  if (block.type === 'action') return <Action block={block} />;
  if (block.type === 'counter') return <Counter block={block} />;
  if (block.type === 'chart') return <Chart block={block} />;
  return <Track block={block} />;
}

/** Whether a `when` holds right now: every condition the author set must match. */
function holds(when: StoryCondition, scope: StoryScope, time: number, playing: boolean) {
  if (when.from !== undefined && time < when.from) return false;
  if (when.to !== undefined && time >= when.to) return false;
  if (when.playing !== undefined && when.playing !== playing) return false;
  if (when.side !== undefined) {
    const role = scope.focused ? 'focused' : 'compared';
    if (when.side !== role && when.side !== scope.runId) return false;
  }
  if (when.steps) {
    const step = stepAt(scope.steps, time);
    if (step < when.steps[0] || step > when.steps[1]) return false;
  }
  return true;
}

/**
 * A block that shows only while its condition holds. It keeps its space hidden rather than collapsing, so nothing
 * below it jumps as the playhead moves; `aria-hidden` and `inert` take it out of reading and tab order meanwhile.
 */
export function When({ block }: { block: Of<'when'> }) {
  const scope = useStory();
  const { status } = usePlayerState();
  const on = usePlayhead((time) => holds(block.when, scope, time, status === 'playing'));
  return (
    <div className="st-when" data-on={on || undefined} aria-hidden={!on} inert={!on} data-testid="story-when">
      {block.children.map((child) => (
        <Leaf key={child.id} block={child} />
      ))}
    </div>
  );
}

export function NoteLine({ block }: { block: Of<'note'> }) {
  const { go } = useStory();
  return (
    <aside className="st-note" data-by={block.by}>
      <button type="button" onClick={() => go({ at: block.at })}>
        {formatClock(block.at)}
      </button>
      <p>
        <Inline parts={block.inline} />
        <span className="st-note-by"> {block.by === 'person' ? 'note' : `${block.by} note`}</span>
      </p>
    </aside>
  );
}

/**
 * One moment in the lyrics: a time, a title that jumps there (and opens its tab and filter), and the sentences, stills
 * and data that explain it. Current, past and future are data attributes; the panel decides which is current.
 */
export function Moment({ block, state }: { block: Of<'moment'>; state: 'past' | 'current' | 'future' }) {
  const { go, steps } = useStory();
  const at = targetTime(block.target, steps) ?? 0;
  return (
    <li className="st-moment" data-state={state} data-current={state === 'current' || undefined} data-testid="story-moment">
      <button type="button" className="st-moment-head" onClick={() => go(block.target)}>
        <time>{formatClock(at)}</time>
        <span className="st-moment-title">
          <Inline parts={block.title} />
        </span>
        {block.target.tab ? <span className="st-moment-where">{guideWhere({ title: '', ...block.target }, undefined)}</span> : null}
      </button>
      {block.children.length ? (
        <div className="st-moment-body">
          {block.children.map((child) => (
            <Leaf key={child.id} block={child} />
          ))}
        </div>
      ) : null}
    </li>
  );
}
