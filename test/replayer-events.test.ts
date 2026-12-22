// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createReplayer } from '../src/client/playback/replayer.ts';

const START = 1_000_000;
const BODY = 10;
const OVERLAY = 20;
const DIALOG = 21;
const SHEET = 8;

const element = (id: number, tagName: string, attributes: Record<string, string> = {}, childNodes: unknown[] = []) => ({
  type: 2,
  id,
  tagName,
  attributes,
  childNodes,
});
const text = (id: number, textContent: string) => ({ type: 3, id, textContent });
const at = (offset: number, data: Record<string, unknown>) => ({ type: 3, timestamp: START + offset, data });
const mutation = (offset: number, change: { adds?: unknown[]; removes?: unknown[] }) =>
  at(offset, { source: 0, adds: [], removes: [], texts: [], attributes: [], ...change });
const sheetRules = (offset: number, change: { adds?: unknown[]; removes?: unknown[] }) => at(offset, { source: 8, id: SHEET, ...change });
/** A pointer move recorded the way rrweb batches them: stamped at its last position, starting half a second earlier. */
const pointerMove = (offset: number) =>
  at(offset, {
    source: 1,
    positions: [
      { x: 10, y: 10, id: BODY, timeOffset: -500 },
      { x: 40, y: 40, id: BODY, timeOffset: 0 },
    ],
  });

/**
 * A page that opens a dialog over an overlay at 1.0 s and closes both at 2.0 s, drops a style rule at 2.1 s, and
 * has a pointer move ending at 2.3 s, so a seek to 2.5 s ends on that move.
 */
function recording() {
  const head = element(4, 'head', {}, [element(SHEET, 'style', { id: 'sheet' })]);
  const body = element(BODY, 'body', {}, [element(5, 'main', {}, [text(6, 'page')])]);
  const node = { type: 0, id: 1, childNodes: [element(3, 'html', {}, [head, body])] };
  return [
    { type: 4, timestamp: START, data: { href: 'https://a.test/', width: 800, height: 600 } },
    { type: 2, timestamp: START + 10, data: { node, initialOffset: { top: 0, left: 0 } } },
    sheetRules(300, { adds: [{ rule: '.dropped { color: red; }', index: 0 }] }),
    sheetRules(310, { adds: [{ rule: '.kept { color: blue; }', index: 1 }] }),
    mutation(1000, {
      adds: [
        { parentId: BODY, nextId: null, node: element(OVERLAY, 'div', { class: 'overlay' }) },
        { parentId: BODY, nextId: null, node: element(DIALOG, 'div', { role: 'dialog' }) },
        { parentId: DIALOG, nextId: null, node: text(22, 'Settings') },
      ],
    }),
    mutation(2000, {
      removes: [
        { parentId: BODY, id: OVERLAY },
        { parentId: BODY, id: DIALOG },
      ],
    }),
    sheetRules(2100, { removes: [{ index: 0 }] }),
    pointerMove(2300),
    pointerMove(6000),
    mutation(8000, { adds: [{ parentId: 5, nextId: null, node: text(30, ' done') }] }),
  ];
}

const roots: HTMLElement[] = [];

function mount(events: ReturnType<typeof recording>) {
  const root = document.createElement('div');
  document.body.append(root);
  roots.push(root);
  // why: jsdom's iframe fails rrweb's sandbox check, which only the unprotected-rebuild escape hatch skips.
  const replayer = createReplayer(events, { root, mouseTail: false, showWarning: false, UNSAFE_replayCanvas: true });
  const page = () => {
    const document = replayer.iframe.contentDocument;
    if (!document) throw new Error('the replayed page is gone');
    return document;
  };
  return {
    replayer,
    dialogOpen: () => page().querySelector('[role="dialog"], .overlay') !== null,
    rules: () =>
      [...page().styleSheets]
        .flatMap((sheet) => [...sheet.cssRules])
        .flatMap((rule) => ('selectorText' in rule && typeof rule.selectorText === 'string' ? [rule.selectorText] : []))
        .filter((selector) => selector === '.dropped' || selector === '.kept'),
  };
}

describe('the rrweb player Replays mounts', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) root.remove();
  });

  it('keeps a closed dialog closed after seeking past it, rewinding, playing through and seeking again', async () => {
    const { replayer, dialogOpen } = mount(recording());
    replayer.pause(2500);
    expect(dialogOpen()).toBe(false);
    replayer.pause(5000);
    expect(dialogOpen()).toBe(false);

    replayer.pause(1500);
    expect(dialogOpen()).toBe(true);
    replayer.play(1500);
    await vi.waitFor(() => expect(dialogOpen()).toBe(false), { timeout: 3000 });

    replayer.pause(1500);
    expect(dialogOpen()).toBe(true);
    replayer.pause(5000);
    expect(dialogOpen()).toBe(false);
    replayer.pause(9000);
    expect(dialogOpen()).toBe(false);
    replayer.destroy();
  });

  it('leaves the recording as recorded after seeks in both directions', () => {
    const events = recording();
    const { replayer } = mount(events);
    for (const time of [2500, 5000, 0, 1500, 9000, 2500]) replayer.pause(time);
    expect(events).toStrictEqual(recording());
    replayer.destroy();
  });

  it('drops a style rule once when the seek before ended on a pointer move', () => {
    const { replayer, rules } = mount(recording());
    replayer.pause(2500);
    expect(rules()).toEqual(['.kept']);
    replayer.pause(5000);
    expect(rules()).toEqual(['.kept']);
    replayer.destroy();
  });
});
