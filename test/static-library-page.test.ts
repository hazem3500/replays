// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://localhost/"}
import { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { libraryQuery } from '../src/client/index/library-query.ts';
import { staticLibraryPage } from '../src/shared/library-page.ts';
import { summarizeReplay } from '../src/shared/replay.ts';
import { replay } from './fixtures.ts';
import { setupMockApi } from './msw/server.ts';

const { mock } = setupMockApi();
const loadLibrary = () => new QueryClient().fetchInfiniteQuery(libraryQuery('library=1'));

function recording(id: string, capturedAt: string) {
  const bundle = replay(id);
  bundle.meta.capturedAt = capturedAt;
  return summarizeReplay(bundle);
}

describe('the static demo library', () => {
  it('loads in the viewer newest first, however old the samples are', async () => {
    const page = staticLibraryPage([recording('older', '2020-01-01T00:00:00.000Z'), recording('newer', '2020-02-01T00:00:00.000Z')]);
    mock(http.get('*/api/replays', () => HttpResponse.json(page)));
    const loaded = await loadLibrary();
    expect(loaded.pages[0]?.entries.map((entry) => entry.id)).toEqual(['newer', 'older']);
  });

  it('fails the load when a host answers the list request with its HTML fallback page', async () => {
    mock(http.get('*/api/replays', () => HttpResponse.html('<!doctype html><title>replays</title>')));
    await expect(loadLibrary()).rejects.toThrow('Replays library data is unavailable');
  });
});
