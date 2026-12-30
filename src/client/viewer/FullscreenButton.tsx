import type { RefObject } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { IconButton } from '@/components/icon-button.tsx';
import { useFullscreenPresence } from '../hooks/use-fullscreen-presence.ts';
import { useFullscreenElement } from '../hooks/use-player-fullscreen.ts';
import { shortcutLabel } from '../shortcuts.ts';
import { useViewer } from './context.ts';

export function FullscreenButton({ region }: { region?: RefObject<HTMLElement | null> }) {
  const presence = useFullscreenPresence(region !== undefined);
  const { switchFullscreen } = useViewer();
  const element = useFullscreenElement();
  const fullscreen = element !== null && (!region || element === region.current);
  if (!document.fullscreenEnabled) return null;
  return (
    <IconButton
      ref={presence}
      className={region ? 'fullscreen-button' : 'ct-phone-fullscreen'}
      label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
      shortcut={shortcutLabel('fullscreen')}
      tooltipSide="left"
      aria-pressed={fullscreen}
      onClick={switchFullscreen}
    >
      {fullscreen ? <AnimatedIcon name="minimize" /> : <AnimatedIcon name="maximize" />}
    </IconButton>
  );
}
