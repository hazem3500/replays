import type { ReactNode } from 'react';

import type { ReplayVideoTrack } from '../../shared/video-tracks.ts';
import { useVideoTrackSync } from '../hooks/use-video-track-sync.ts';
import { usePlayer } from '../player.ts';
import { type VideoTracksLayout, videoTrackUrl } from '../video-tracks.ts';
// oxlint-disable-next-line import/no-unassigned-import -- why: the track panel's styles load with the lazy viewer chunk.
import './video-tracks.css';

interface TrackProps {
  replayId: string;
  track: ReplayVideoTrack;
}

function VideoTrack({ replayId, track }: TrackProps) {
  const video = useVideoTrackSync(track, usePlayer());
  return (
    <figure className="video-track" data-kind={track.kind}>
      <figcaption>{track.label}</figcaption>
      <video
        ref={video}
        src={videoTrackUrl(replayId, track.id)}
        width={track.width}
        height={track.height}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        aria-label={track.label}
      />
    </figure>
  );
}

interface VideoTracksProps {
  replayId: string;
  videos: VideoTracksLayout;
}

/** The replay's video tracks, each held on the replay clock; in `only` layout they cover the (blank) tab stage. */
export function VideoTracks({ replayId, videos }: VideoTracksProps) {
  return (
    <div className="video-tracks" data-layout={videos.layout} data-count={videos.tracks.length}>
      {videos.tracks.map((track) => (
        <VideoTrack key={track.id} replayId={replayId} track={track} />
      ))}
    </div>
  );
}

interface VideoStageProps {
  replayId: string;
  videos: VideoTracksLayout | undefined;
  children: ReactNode;
}

/** Puts the tracks beside the tab stage when the replay has both; otherwise the stage renders as it always has. */
export function VideoStage({ replayId, videos, children }: VideoStageProps) {
  if (videos?.layout !== 'side') return children;
  return (
    <div className="video-stage">
      {children}
      <VideoTracks replayId={replayId} videos={videos} />
    </div>
  );
}
