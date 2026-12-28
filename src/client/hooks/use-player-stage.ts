import { type MouseEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Playback, Viewport } from '../player.ts';
import { playPauseWithSound } from '../playback/sound-consent.ts';
import { exportCaptionScale } from '../step-caption.ts';
import { fitViewport } from '../timeline.ts';

export function useStagePlayback(player: Playback, switchFullscreen: () => void) {
  const [flash, setFlash] = useState<{ id: number; kind: 'play' | 'pause' }>();
  const pressAt = useRef<{ x: number; y: number } | undefined>(undefined);
  const clickTimer = useRef(0);
  const pointerType = useRef('mouse');
  useEffect(() => () => window.clearTimeout(clickTimer.current), []);
  return {
    flash,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        pressAt.current = { x: event.clientX, y: event.clientY };
        pointerType.current = event.pointerType;
      },
      onClick: (event: MouseEvent) => {
        const start = pressAt.current;
        pressAt.current = undefined;
        if (event.button !== 0 || (pointerType.current === 'mouse' && event.detail > 1)) return;
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
        if (document.getSelection()?.isCollapsed === false) return;
        window.clearTimeout(clickTimer.current);
        clickTimer.current = window.setTimeout(() => {
          const willPlay = player.getState().status !== 'playing';
          playPauseWithSound(player);
          setFlash((current) => ({ id: (current?.id ?? 0) + 1, kind: willPlay ? 'play' : 'pause' }));
        }, 220);
      },
      onDoubleClick: () => {
        if (pointerType.current !== 'mouse') return;
        window.clearTimeout(clickTimer.current);
        switchFullscreen();
      },
    },
  };
}

export function useStageViewport(viewport: Viewport) {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    const target = host.current;
    if (!element || !target) return;
    target.style.width = `${viewport.width}px`;
    target.style.height = `${viewport.height}px`;
    const apply = () => {
      const edgeToEdge = element.clientWidth <= 720;
      element.toggleAttribute('data-edge-to-edge', edgeToEdge);
      const overlay = getComputedStyle(element).getPropertyValue('--fullscreen-overlay') !== '';
      const fit = fitViewport({ width: element.clientWidth, height: element.clientHeight }, viewport, edgeToEdge || overlay ? 0 : 12);
      target.style.transform = `scale(${fit.scale})`;
      target.style.setProperty('--player-scale', String(fit.scale));
      const width = viewport.width * fit.scale;
      const height = viewport.height * fit.scale;
      const rect = frame.current;
      if (rect) {
        rect.style.transform = `translate(${fit.x}px, ${fit.y}px)`;
        rect.style.width = `${width}px`;
        rect.style.height = `${height}px`;
      }
      const wrap = element.parentElement;
      if (wrap) {
        wrap.style.setProperty('--frame-x', `${fit.x}px`);
        wrap.style.setProperty('--frame-y', `${fit.y}px`);
        wrap.style.setProperty('--caption-scale', String(exportCaptionScale(viewport.width) * fit.scale));
        wrap.style.setProperty('--frame-w', `${width}px`);
        wrap.style.setProperty('--frame-h', `${height}px`);
        wrap.style.setProperty('--frame-right', `${element.clientWidth - fit.x - width}px`);
        wrap.style.setProperty('--frame-bottom', `${element.clientHeight - fit.y - height}px`);
      }
    };
    const observer = new ResizeObserver(apply);
    observer.observe(element);
    apply();
    return () => observer.disconnect();
  }, [viewport]);
  return { box, host, frame };
}
