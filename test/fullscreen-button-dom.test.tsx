// @vitest-environment happy-dom
import { createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ViewerContext, type InspectorTab, type ViewerActions } from '../src/client/viewer/context.ts';
import { FullscreenButton } from '../src/client/viewer/FullscreenButton.tsx';
import type { ReplayError } from '../src/client/issues.ts';
import { settle } from './settle.ts';

let host: HTMLDivElement;
let root: Root;

function testViewer(): ViewerActions {
  return {
    steps: [],
    errors: [],
    setTab: vi.fn<(tab: InspectorTab) => void>(),
    setExpandedRequest: vi.fn<(id: string | undefined) => void>(),
    goToStep: vi.fn<(index: number) => void>(),
    goToNextStep: vi.fn<() => void>(),
    goToPreviousStep: vi.fn<() => void>(),
    jumpToError: vi.fn<(error: ReplayError) => void>(),
    goToNextError: vi.fn<() => void>(),
    goToPreviousError: vi.fn<() => void>(),
    copyLink: vi.fn<() => void>(),
    switchFullscreen: vi.fn<() => void>(),
    openShortcuts: vi.fn<() => void>(),
    notify: vi.fn<(message: string) => void>(),
    captions: false,
    switchCaptions: vi.fn<() => void>(),
  };
}

function mount(button: ReturnType<typeof createElement>) {
  return settle(() => root.render(createElement(ViewerContext, { value: testViewer() }, button)));
}

describe('fullscreen button presence', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    host = document.createElement('div');
    host.className = 'stage-wrap';
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await settle(() => root.unmount());
    host.remove();
    Reflect.deleteProperty(document, 'fullscreenEnabled');
    vi.unstubAllGlobals();
  });

  it('hides the floating button until the pointer is over the stage', async () => {
    await mount(createElement(FullscreenButton, { region: createRef<HTMLElement>() }));
    expect(host.querySelector<HTMLElement>('.fullscreen-button')?.style.opacity).toBe('0');
  });

  it('keeps an inline button visible and clickable when it sits inside the stage', async () => {
    await mount(createElement(FullscreenButton));
    const button = host.querySelector<HTMLElement>('.ct-phone-fullscreen');
    expect(button).not.toBeNull();
    expect(button?.style.opacity).toBe('');
    expect(button?.style.pointerEvents).toBe('');
  });
});
