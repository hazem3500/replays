import { type CSSProperties, type ReactNode, useState } from 'react';

import { useReplayFirstPaint } from '../hooks/use-replay-first-paint.ts';
import { useTileCoverMotion } from '../hooks/use-tile-cover-motion.ts';
import { useStageFlashMotion } from '../hooks/use-stage-flash-motion.ts';
import { useStagePlayback, useStageViewport } from '../hooks/use-player-stage.ts';
import { usePlayer, useViewport } from '../player.ts';
import { freshPoster } from '../transitions/open-hint.ts';
import { useViewer } from './context.ts';

interface StageStyle extends CSSProperties {
  '--viewport-ratio': string;
  '--viewport-aspect': number;
}

export function PlayerStage() {
  const player = usePlayer();
  const viewport = useViewport();
  const { box, host, frame } = useStageViewport(viewport);
  const { switchFullscreen } = useViewer();
  const { flash, handlers } = useStagePlayback(player, switchFullscreen);
  const [cover] = useState(freshPoster);
  const painted = useReplayFirstPaint(host, player);
  const covering = Boolean(cover) && !painted;
  const coverImage = useTileCoverMotion(painted);
  const style: StageStyle = {
    '--viewport-ratio': `${viewport.width} / ${viewport.height}`,
    '--viewport-aspect': viewport.width / viewport.height,
  };

  return (
    <div
      ref={box}
      className="player-stage"
      style={style}
      id="replay-player"
      data-testid="replay-player"
      role="img"
      aria-label="Recorded page at the playhead"
      tabIndex={-1}
      {...handlers}
    >
      <div ref={frame} className="player-frame">
        <div ref={host} className="player-host" inert />
        {cover ? (
          <img
            ref={coverImage}
            className="player-cover"
            src={cover}
            alt=""
            decoding="sync"
            draggable={false}
            data-covering={covering || undefined}
          />
        ) : null}
      </div>
      {flash ? (
        <StageFlash key={flash.id} kind={flash.kind}>
          <svg viewBox="0 0 24 24">
            {flash.kind === 'play' ? <path d="M8 5.5v13l10.5-6.5z" /> : <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />}
          </svg>
        </StageFlash>
      ) : null}
    </div>
  );
}

function StageFlash({ kind, children }: { kind: 'play' | 'pause'; children: ReactNode }) {
  const ref = useStageFlashMotion();
  return (
    <span ref={ref} className="stage-flash" data-kind={kind} aria-hidden="true" data-testid="stage-flash">
      {children}
    </span>
  );
}
