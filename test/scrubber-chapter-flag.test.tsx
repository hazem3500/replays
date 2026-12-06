import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ChapterLabels, chapterNamePlace } from '../src/client/viewer/ScrubberParts.tsx';
import type { StoryChapter } from '../src/client/viewer/story/outline.ts';

const chapter = (name: string, start: number): StoryChapter => ({ name, start, beats: [], failing: false, summary: '' });
const chapters = [chapter('Home', 0), chapter('Checkout', 5000)];
const names = (flagX?: number) =>
  [
    ...renderToStaticMarkup(<ChapterLabels chapters={chapters} width={1000} duration={10_000} flagX={flagX} />).matchAll(
      /scrubber-chapter-name"[^>]*>([^<]+)/g,
    ),
  ].map((match) => match[1]);

describe('chapter names and the break flag', () => {
  it('moves a name the flag would cover past the flag label', () => {
    expect(names()).toEqual(['Home', 'Checkout']);
    expect(names(560)).toEqual(['Home', 'Checkout']);
    expect(chapterNamePlace(500, 1000, 560)).toEqual({ offset: 128, room: 140 });
  });

  it('keeps only the tick when neither side of the flag has room', () => {
    expect(chapterNamePlace(500, 640, 560)).toBeUndefined();
  });

  it('keeps a name when the flag stands far enough along its chapter', () => {
    expect(names(900)).toEqual(['Home', 'Checkout']);
  });
});
