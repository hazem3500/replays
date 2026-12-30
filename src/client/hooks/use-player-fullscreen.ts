import { type RefObject, useEffect, useSyncExternalStore } from 'react';

import type { Playback } from '../player.ts';

function subscribeFullscreen(update: () => void) {
  document.addEventListener('fullscreenchange', update);
  return () => document.removeEventListener('fullscreenchange', update);
}

export function useFullscreenElement() {
  return useSyncExternalStore(
    subscribeFullscreen,
    () => document.fullscreenElement,
    () => null,
  );
}

function lockOrientation(player: Playback) {
  const viewport = player.getViewport();
  if (viewport.width <= viewport.height) return;
  const orientation = screen.orientation as ScreenOrientation & { lock?: (orientation: 'landscape') => Promise<void> };
  return orientation?.lock?.('landscape').catch(() => {});
}

export function usePlayerFullscreen(region: RefObject<HTMLElement | null>, player: Playback) {
  useEffect(() => {
    const element = region.current;
    if (!element) return;
    let entered = false;
    const update = () => {
      if (document.fullscreenElement === element) {
        entered = true;
        void lockOrientation(player);
      } else if (entered) {
        entered = false;
        screen.orientation?.unlock();
      }
    };
    document.addEventListener('fullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      if (entered) screen.orientation?.unlock();
    };
  }, [player, region]);
  useFullscreenControls(region, player);
  return () => {
    const action = document.fullscreenElement ? document.exitFullscreen() : region.current?.requestFullscreen?.();
    // why: browser policy can deny fullscreen even when the API is present.
    void action?.catch(() => {});
  };
}

const CONTROL_HEIGHTS = [
  { selector: '.transport', property: '--fullscreen-controls-height' },
  { selector: '.ct-phone-switch', property: '--fullscreen-switch-height' },
] as const;

/** Mirrors the control bars' heights into CSS vars; bars come and go (compare layouts, breakpoints), so the set is re-read on DOM changes. */
function observeControlSizes(element: HTMLElement) {
  const observed = new Set<Element>();
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const entry = CONTROL_HEIGHTS.find(({ selector }) => target.matches(selector));
      if (entry) element.style.setProperty(entry.property, `${target.getBoundingClientRect().height}px`);
    }
  });
  const sync = () => {
    const present = new Set(element.querySelectorAll(CONTROL_HEIGHTS.map(({ selector }) => selector).join(',')));
    for (const target of observed) {
      if (present.has(target)) continue;
      sizes.unobserve(target);
      observed.delete(target);
    }
    for (const target of present) {
      if (observed.has(target)) continue;
      sizes.observe(target);
      observed.add(target);
    }
    for (const { selector, property } of CONTROL_HEIGHTS) {
      if (!element.querySelector(selector)) element.style.removeProperty(property);
    }
  };
  const mutations = new MutationObserver(sync);
  mutations.observe(element, { childList: true, subtree: true });
  sync();
  return () => {
    mutations.disconnect();
    sizes.disconnect();
    for (const { property } of CONTROL_HEIGHTS) element.style.removeProperty(property);
  };
}

function useFullscreenControls(region: RefObject<HTMLElement | null>, player: Playback) {
  useEffect(() => {
    const element = region.current;
    if (!element) return;
    let timer = 0;
    const active = () => document.fullscreenElement === element;
    const stopObservingSizes = observeControlSizes(element);
    const keepVisible = () =>
      element.hasAttribute('data-controls-focused') ||
      element.querySelector(
        '.transport :focus-visible, .ct-phone-switch :focus-visible, [data-popup-open], [data-scrubbing], [role="dialog"]',
      ) !== null;
    const reveal = () => {
      window.clearTimeout(timer);
      element.removeAttribute('data-controls-hidden');
      if (active() && player.getState().status === 'playing') {
        timer = window.setTimeout(() => {
          if (!keepVisible()) element.setAttribute('data-controls-hidden', '');
        }, 3000);
      }
    };
    let revealOnly = false;
    let pointerFocus = false;
    const onPress = () => {
      pointerFocus = true;
      element.removeAttribute('data-controls-focused');
      revealOnly = active() && element.hasAttribute('data-controls-hidden');
    };
    const onClick = (event: MouseEvent) => {
      pointerFocus = false;
      if (!active()) return;
      if (revealOnly || element.hasAttribute('data-controls-hidden')) {
        event.preventDefault();
        event.stopPropagation();
      }
      revealOnly = false;
      reveal();
    };
    const onMove = (event: PointerEvent) => {
      if (active() && event.pointerType === 'mouse') reveal();
    };
    const onFocus = (event: Event) => {
      if (!active()) return;
      if (event.type === 'keydown') pointerFocus = false;
      const target = event.type === 'focusout' && event instanceof FocusEvent ? event.relatedTarget : event.target;
      const inControls = target instanceof Element && target.closest('.transport, .ct-phone-switch') !== null;
      element.toggleAttribute('data-controls-focused', !pointerFocus && inControls);
      reveal();
    };
    const unsubscribe = player.subscribeState(reveal);
    document.addEventListener('fullscreenchange', reveal);
    element.addEventListener('pointerdown', onPress, true);
    element.addEventListener('click', onClick, true);
    element.addEventListener('pointermove', onMove);
    element.addEventListener('focusin', onFocus);
    element.addEventListener('focusout', onFocus);
    element.addEventListener('keydown', onFocus);
    return () => {
      window.clearTimeout(timer);
      stopObservingSizes();
      element.removeAttribute('data-controls-focused');
      unsubscribe();
      document.removeEventListener('fullscreenchange', reveal);
      element.removeEventListener('pointerdown', onPress, true);
      element.removeEventListener('click', onClick, true);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('focusin', onFocus);
      element.removeEventListener('focusout', onFocus);
      element.removeEventListener('keydown', onFocus);
      element.removeAttribute('data-controls-hidden');
    };
  }, [player, region]);
}
