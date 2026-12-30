// @vitest-environment happy-dom
import { createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePlayerFullscreen } from '../src/client/hooks/use-player-fullscreen.ts';
import { ReplayController, type Playback } from '../src/client/player.ts';
import { replay } from './fixtures.ts';
import { settle } from './settle.ts';

let host: HTMLDivElement;
let root: Root;
let fullscreen: Element | null;
const lock = vi.fn<(orientation: string) => Promise<void>>();
const unlock = vi.fn<() => void>();

function Player({ player, switchHeight }: { player: Playback; switchHeight?: number }) {
  const region = useRef<HTMLElement>(null);
  usePlayerFullscreen(region, player);
  return (
    <section ref={region}>
      <button type="button">Fullscreen</button>
      {switchHeight === undefined ? null : <div className="ct-phone-switch" data-height={switchHeight} />}
    </section>
  );
}

const observed = new Set<Element>();
let resizeCallback: ResizeObserverCallback | undefined;

class FakeResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    resizeCallback = callback;
  }
  observe(target: Element) {
    observed.add(target);
  }
  unobserve(target: Element) {
    observed.delete(target);
  }
  disconnect() {
    observed.clear();
  }
}

function reportSizes() {
  const entries = [...observed].map((target) => {
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ height: Number(target.getAttribute('data-height')) } as DOMRect);
    return { target } as ResizeObserverEntry;
  });
  return settle(() => resizeCallback?.(entries, {} as ResizeObserver));
}

async function enter(viewport = { width: 1440, height: 900 }) {
  const bundle = replay();
  bundle.meta.viewport = viewport;
  const player = new ReplayController(bundle);
  await settle(() => root.render(createElement(Player, { player })));
  fullscreen = host.firstElementChild;
  await settle(() => document.dispatchEvent(new Event('fullscreenchange')));
}

describe('player fullscreen orientation', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    fullscreen = null;
    lock.mockResolvedValue();
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreen });
    vi.stubGlobal('screen', { orientation: { lock, unlock } });
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    observed.clear();
  });

  afterEach(async () => {
    await settle(() => root.unmount());
    host.remove();
    Reflect.deleteProperty(document, 'fullscreenElement');
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('locks a wide replay to landscape and unlocks when the system exits fullscreen', async () => {
    await enter();
    expect(lock).toHaveBeenCalledWith('landscape');
    fullscreen = null;
    await settle(() => document.dispatchEvent(new Event('fullscreenchange')));
    expect(unlock).toHaveBeenCalledOnce();
  });

  it('does not rotate a portrait recording into landscape', async () => {
    await enter({ width: 390, height: 844 });
    expect(lock).not.toHaveBeenCalled();
  });

  it('leaves fullscreen usable when orientation locking is denied', async () => {
    lock.mockRejectedValue(new DOMException('Denied', 'NotSupportedError'));
    await enter();
    expect(fullscreen).toBe(host.firstElementChild);
    expect(host.querySelector('button')?.textContent).toBe('Fullscreen');
  });

  it('releases the orientation when the viewer unmounts while fullscreen', async () => {
    await enter();
    await settle(() => root.render(null));
    expect(unlock).toHaveBeenCalledOnce();
  });

  it('sizes the top captions to a phone switch that mounts after the player did', async () => {
    const player = new ReplayController(replay());
    await settle(() => root.render(createElement(Player, { player })));
    await settle(() => root.render(createElement(Player, { player, switchHeight: 52 })));
    await reportSizes();
    expect(
      host.firstElementChild instanceof HTMLElement && host.firstElementChild.style.getPropertyValue('--fullscreen-switch-height'),
    ).toBe('52px');
  });

  it('drops the switch height when the phone switch unmounts', async () => {
    const player = new ReplayController(replay());
    await settle(() => root.render(createElement(Player, { player, switchHeight: 52 })));
    await reportSizes();
    await settle(() => root.render(createElement(Player, { player })));
    expect(
      host.firstElementChild instanceof HTMLElement && host.firstElementChild.style.getPropertyValue('--fullscreen-switch-height'),
    ).toBe('');
  });
});
