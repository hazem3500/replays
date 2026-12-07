import type { Viewport } from './types.ts';

/**
 * The picture of a video replay (isVideoReplay): its MP4 behind the part of rrweb's Replayer the controller drives.
 * Offsets are milliseconds from the first frame, the clock every track of a video replay counts on, and the wrapper
 * is the box the cursor, effects and outline layers draw on, sized to the recorded viewport like rrweb's.
 */
export class VideoStage {
  readonly wrapper: HTMLDivElement;
  private readonly video: HTMLVideoElement;
  private readonly finishListeners = new Set<() => void>();
  private readonly errorListeners = new Set<() => void>();

  constructor(root: HTMLElement, src: string, viewport: Viewport, speed: number) {
    const document = root.ownerDocument;
    this.wrapper = document.createElement('div');
    this.wrapper.className = 'replayer-wrapper';
    this.video = document.createElement('video');
    this.video.className = 'replayer-video';
    this.video.width = viewport.width;
    this.video.height = viewport.height;
    // why: a recorded screen has no sound worth starting with, and muted playback is never blocked by autoplay rules.
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.preload = 'auto';
    this.video.disablePictureInPicture = true;
    this.video.src = src;
    // invariant: after `src`, whose load algorithm resets the rate to `defaultPlaybackRate`.
    this.setConfig({ speed });
    this.video.addEventListener('ended', this.ended);
    this.video.addEventListener('error', this.fail);
    this.wrapper.append(this.video);
    root.append(this.wrapper);
  }

  /** The MP4 could not be loaded; nothing will play until another stage is mounted. */
  get failed() {
    return this.wrapper.hasAttribute('data-failed');
  }

  play(offset: number) {
    const seconds = this.moveTo(offset);
    // why: play() on ended media restarts it from 0, so a start past the end of an MP4 shorter than meta.duration finishes.
    if (seconds >= this.video.duration) {
      queueMicrotask(this.endedIfStillPast);
      return;
    }
    // why: a play cut short by a pause or seek rejects; the controller's clock already follows the element either way.
    this.video.play().catch(() => null);
  }

  /** Without an offset the picture stays where it is, as rrweb's pause does. */
  pause(offset?: number) {
    this.video.pause();
    if (offset !== undefined) this.moveTo(offset);
  }

  getCurrentTime() {
    return this.video.currentTime * 1000;
  }

  setConfig(config: { speed?: number }) {
    if (config.speed === undefined) return;
    this.video.defaultPlaybackRate = config.speed;
    this.video.playbackRate = config.speed;
  }

  /** `error`: the MP4 could not be loaded or decoded (missing upload, unsupported codec); the stage says so itself. */
  on(event: 'finish' | 'error', listener: () => void) {
    (event === 'finish' ? this.finishListeners : this.errorListeners).add(listener);
  }

  destroy() {
    this.finishListeners.clear();
    this.errorListeners.clear();
    this.video.removeEventListener('ended', this.ended);
    this.video.removeEventListener('error', this.fail);
    this.video.pause();
    // invariant: dropping the source releases the element's media buffer and any range request still open.
    this.video.removeAttribute('src');
    this.video.load();
    this.wrapper.remove();
  }

  private moveTo(offset: number) {
    const seconds = Math.max(0, offset) / 1000;
    if (Math.abs(this.video.currentTime - seconds) > 0.001) this.video.currentTime = seconds;
    return seconds;
  }

  private readonly endedIfStillPast = () => {
    // why: a seek in the same task may have moved back inside the MP4 since the play that queued this.
    if (this.video.currentTime >= this.video.duration) this.ended();
  };

  private readonly ended = () => {
    for (const listener of this.finishListeners) listener();
  };

  private readonly fail = () => {
    if (this.failed) return;
    this.wrapper.setAttribute('data-failed', '');
    const notice = this.wrapper.ownerDocument.createElement('p');
    notice.className = 'replayer-video-error';
    notice.setAttribute('role', 'status');
    notice.textContent = "This replay's video could not be loaded.";
    this.wrapper.append(notice);
    for (const listener of this.errorListeners) listener();
  };
}
