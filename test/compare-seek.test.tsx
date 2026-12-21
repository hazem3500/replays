// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { CompareSession } from '@/compare/session.ts';
import { compareTiles } from '@/compare/tiles.ts';
import { useSeekValue } from '@/hooks/use-scrubber-value.ts';
import { replay } from './fixtures.ts';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function comparison(aligned: boolean) {
  const long = replay('long');
  long.events.push({ type: 3, timestamp: 41000 });
  long.meta.duration = 41000;
  const short = replay('short');
  short.meta.duration = 8000;
  if (!aligned) short.steps = [];
  return new CompareSession(compareTiles([long, short].map((bundle) => ({ id: bundle.meta.id, bundle }))), 'long');
}

function Range({ session }: { session: CompareSession }) {
  const { input, duration } = useSeekValue(session.player, [], 500);
  return <input ref={input} type="range" max={duration} />;
}

describe('Compare seek bar', () => {
  it('resizes the mounted seek range when an aligned comparison focuses a shorter recording', () => {
    const session = comparison(true);
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      act(() => root.render(<Range session={session} />));
      const range = host.querySelector('input');
      if (!range) throw new Error('Seek range did not mount');
      expect(range.max).toBe('40000');
      act(() => session.focus('short'));
      expect(range.max).toBe('1000');
      act(() => session.clock.seek(40000));
      expect(range.value).toBe(range.max);
    } finally {
      act(() => root.unmount());
    }
  });

  it('keeps the unaligned playhead moving past the shorter focused tile until the last tile ends', () => {
    const session = comparison(false);
    session.focus('short');
    session.player.seek(40000);
    expect(session.player.getTime()).toBe(40000);
    expect(session.player.getTime()).toBe(session.player.duration);
  });

  it('ends Single at the last playable event rather than the metadata duration', () => {
    const session = comparison(false);
    session.focus('short');
    session.clock.setScope('short');
    session.player.seek(8000);
    expect(session.player.getTime()).toBe(1000);
    expect(session.player.duration).toBe(1000);
  });
});
