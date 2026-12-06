import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ChapterLabels } from '../src/client/viewer/ScrubberParts.tsx';
import type { StoryChapter } from '../src/client/viewer/story/outline.ts';

const chapter = (name: string, start: number): StoryChapter => ({ name, start, beats: [], failing: false, summary: '' });
const chapters = [chapter('Home', 0), chapter('Checkout', 5000)];
const names = (flagX?: number) =>
  [
    ...renderToStaticMarkup(<ChapterLabels chapters={chapters} width={1000} duration={10_000} flagX={flagX} />).matchAll(
      /scrubber-chapter-name">([^<]+)/g,
    ),
  ].map((match) => match[1]);

describe('chapter names and the break flag', () => {
  it('drops a name the flag would cover and keeps its tick', () => {
    expect(names()).toEqual(['Home', 'Checkout']);
    expect(names(560)).toEqual(['Home']);
  });

  it('keeps a name when the flag stands far enough along its chapter', () => {
    expect(names(900)).toEqual(['Home', 'Checkout']);
  });
});
