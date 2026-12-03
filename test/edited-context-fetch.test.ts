// @vitest-environment happy-dom
// @vitest-environment-options {"url": "http://localhost/"}
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, it } from 'vitest';

import { fetchReplay } from '../src/client/queries.ts';
import { replay } from './fixtures.ts';
import { setupMockApi } from './msw/server.ts';

const captured = { version: 1 as const, capturedAt: '2026-10-06T00:00:00.000Z', app: { name: 'Focus' } };
const { mock } = setupMockApi(http.get('*/api/replays/:id', () => HttpResponse.json({ ...replay('demo'), context: captured })));
const contextAnswer = (body: JsonBodyType, status = 200) =>
  mock(http.get('*/api/replays/:id/context', () => HttpResponse.json(body, { status })));

describe('the viewer shows the edited context', () => {
  it('replaces the captured context with the edited one', async () => {
    const edited = { ...captured, app: { name: 'Track' } };
    contextAnswer({ context: edited, edited: { by: 'ada@example.com', at: '2026-12-03T10:00:00.000Z' } });
    expect((await fetchReplay('demo')).context).toEqual(edited);
  });

  it('shows no context once it is cleared', async () => {
    contextAnswer({ context: null, edited: { by: 'ada@example.com', at: '2026-12-03T10:00:00.000Z' } });
    expect((await fetchReplay('demo')).context).toBeUndefined();
  });

  it('keeps the captured context when nothing was edited, the route is missing or the answer is invalid', async () => {
    contextAnswer({ context: captured, edited: null });
    expect((await fetchReplay('demo')).context).toEqual(captured);
    contextAnswer({ error: 'not found' }, 404);
    expect((await fetchReplay('demo')).context).toEqual(captured);
    contextAnswer({ context: { version: 9 }, edited: { by: 'x', at: 'y' } });
    expect((await fetchReplay('demo')).context).toEqual(captured);
  });
});
