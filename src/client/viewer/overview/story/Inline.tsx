import type { StoryInline } from '../../../../shared/story.ts';
import type { StoryBinding } from '../../../../shared/story-syntax.ts';
import { formatClock } from '../../../../shared/replay.ts';
import { usePlayerState, usePlayhead } from '../../../player.ts';
import { stepAt, useStory } from './context.ts';

/** One `{{binding}}`: a live read of playback state. Each binding subscribes to just what it shows. */
function Binding({ name }: { name: StoryBinding }) {
  const { steps, duration, focused } = useStory();
  const tenth = usePlayhead((time) => (name === 'currentTime' || name === 'remaining' ? Math.floor(time / 100) : 0));
  const step = usePlayhead((time) => (name.startsWith('currentStep') ? stepAt(steps, time) : -1));
  const { status } = usePlayerState();
  const value = (() => {
    if (name === 'currentTime') return formatClock(tenth * 100);
    if (name === 'remaining') return formatClock(Math.max(0, duration - tenth * 100));
    if (name === 'duration') return formatClock(duration);
    if (name === 'playing') return status === 'playing' ? 'playing' : 'paused';
    if (name === 'focusedSide') return focused ? 'this run' : 'the other run';
    if (step < 0) return 'before the first step';
    if (name === 'currentStep.index') return String(step + 1);
    if (name === 'currentStep.id') return `step-${step}`;
    return steps[step]?.label ?? '';
  })();
  return (
    <span className="st-bind" data-binding={name}>
      {value}
    </span>
  );
}

/** Inline story text: plain words, `code`, links that leave only to http(s), seek links and bindings. */
export function Inline({ parts }: { parts: readonly StoryInline[] }) {
  const { go } = useStory();
  return parts.map((part, index) => {
    const key = `${index}-${part.kind}`;
    if (part.kind === 'text') return <span key={key}>{part.text}</span>;
    if (part.kind === 'code') return <code key={key}>{part.text}</code>;
    if (part.kind === 'bind') return <Binding key={key} name={part.name} />;
    if (part.kind === 'seek')
      return (
        <button key={key} type="button" className="st-seek" onClick={() => go({ at: part.at })}>
          {part.text}
        </button>
      );
    return (
      <a key={key} href={part.href} target="_blank" rel="noopener noreferrer nofollow">
        {part.text}
      </a>
    );
  });
}
