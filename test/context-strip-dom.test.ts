// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReplayContext } from '../src/shared/context.ts';
import { replay } from './fixtures.ts';
import { ContextStrip } from '../src/client/viewer/overview/ContextStrip.tsx';

let root: Root;
let host: HTMLDivElement;

const META = { ...replay('r').meta, url: 'https://shop.test/', viewport: { width: 1280, height: 720 } };

const withContext = (app: NonNullable<ReplayContext['app']>): { meta: typeof META; context: ReplayContext } => ({
  meta: META,
  context: { version: 1, capturedAt: '2026-10-10T12:00:00.000Z', app },
});

function render(own?: NonNullable<ReplayContext['app']>, peer?: NonNullable<ReplayContext['app']>) {
  const bundle = own ? withContext(own) : { meta: META };
  act(() => root.render(createElement(ContextStrip, { bundle, peers: peer ? [withContext(peer)] : [] })));
}

describe('the Overview context strip', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('shows the headline facts', () => {
    render({ name: 'Shop', environment: 'staging' });
    const facts = [...host.querySelectorAll('[data-testid="overview-context-fact"]')].map((fact) => fact.getAttribute('data-key'));
    expect(facts).toEqual(['url', 'viewport', 'app', 'environment']);
  });

  it('marks only the fact that differs from the compared recording', () => {
    render({ name: 'Shop', version: '2' }, { name: 'Shop', version: '1' });
    const marked = [...host.querySelectorAll('[data-differs]')].map((fact) => fact.getAttribute('data-key'));
    expect(marked).toEqual(['version']);
  });

  it('still shows the page and viewport, and says so, when no context was captured', () => {
    render();
    expect(host.textContent).toContain('No context captured');
    expect(host.textContent).toContain('1280\u00d7720');
    expect(host.querySelector('.ov-ctx-toggle')).toBeNull();
  });

  it('expands to the full context and back', () => {
    render({ name: 'Shop' });
    const toggle = host.querySelector<HTMLButtonElement>('.ov-ctx-toggle');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    act(() => toggle?.click());
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('[data-testid="context-panel"]')).not.toBeNull();
    act(() => toggle?.click());
    expect(host.querySelector('[data-testid="context-panel"]')).toBeNull();
  });
});
