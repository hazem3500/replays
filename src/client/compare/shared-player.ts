import { NO_EFFECTS, type PlaybackEffects } from '../../shared/effects.ts';
import type { Playback, PlayerState, ReplayController, Speed } from '../player.ts';
import type { SharedClock } from './clock.ts';

const NO_GAPS: ReplayController['idleGaps'] = [];

/**
 * The viewer's player while it compares recordings: transport calls (play, seek, speed, scrubbing) drive the
 * shared clock, and everything about one picture (viewport, wrapper, step target outline) is the focused
 * recording's. So the viewer's own transport, shortcuts, steps and inspector work unchanged, scoped to the
 * focused tile, on one timeline. The viewer reads time in the focused recording's own terms (its steps, requests and
 * markers are on its own clock) while the shared clock may line runs up by step, so time and seeks are translated
 * between the two here. Without alignment shared time is each recording's own time.
 */
export class SharedPlayer implements Playback {
  readonly canSkipInactive = false;
  readonly idleGaps = NO_GAPS;
  private readonly clock: SharedClock;
  private readonly timeline: 'viewer' | 'tile';
  private focused: ReplayController;
  private focusedId: string;
  private state: PlayerState;
  private readonly focusListeners = new Set<() => void>();
  private readonly viewportListeners = new Set<() => void>();
  private unsubscribeViewport: () => void;

  constructor(clock: SharedClock, focused: ReplayController, focusedId: string, timeline: 'viewer' | 'tile' = 'viewer') {
    this.timeline = timeline;
    this.clock = clock;
    this.focused = focused;
    this.focusedId = focusedId;
    this.state = this.readState();
    this.unsubscribeViewport = focused.subscribeViewport(this.notifyViewport);
  }

  private get localTime() {
    return this.timeline === 'tile' || this.clock.isAligned();
  }

  /** A moment of this recording's own as the comparison's shared clock counts it. */
  readonly sharedTime = (time: number) => this.clock.sharedTime(this.focusedId, time);

  readonly sharedNow = () => this.clock.getTime();

  get duration() {
    return this.localTime ? this.focused.duration : this.clock.getSnapshot().duration;
  }

  get eventCount() {
    return this.focused.eventCount;
  }

  get wrapper() {
    return this.focused.wrapper;
  }

  pointerTrack() {
    return this.focused.pointerTrack();
  }

  /** The recording the chrome describes; a change notifies viewport listeners (its picture changed). */
  readonly focus = (controller: ReplayController, id: string) => {
    this.focusedId = id;
    if (controller === this.focused) return;
    this.unsubscribeViewport();
    this.focused.clearTarget();
    this.focused = controller;
    this.unsubscribeViewport = controller.subscribeViewport(this.notifyViewport);
    this.notifyViewport();
    for (const listener of this.focusListeners) listener();
  };

  readonly mount = (): (() => void) => {
    throw new Error('Compared recordings mount in their own tiles');
  };

  getEffects(): PlaybackEffects {
    return NO_EFFECTS;
  }

  setEffects() {}

  setZoomSuspended() {}

  readonly highlightTarget = (selector: string, at: number, tone?: 'danger') => this.focused.highlightTarget(selector, at, tone);
  readonly clearTarget = () => this.focused.clearTarget();

  readonly play = () => this.clock.play();
  readonly pause = () => this.clock.pause();
  readonly playPause = () => this.clock.toggle();
  readonly seek = (ms: number) => this.clock.seek(this.clock.sharedTime(this.focusedId, ms));
  readonly isScrubbing = () => this.clock.isScrubbing();
  readonly beginScrub = () => this.clock.beginScrub();
  readonly endScrub = () => this.clock.endScrub();
  readonly setSpeed = (speed: Speed) => this.clock.setSpeed(speed);
  readonly setSkipInactive = () => {};

  readonly getTime = () => (this.localTime ? this.clock.ownTime(this.focusedId) : this.clock.getTime());
  /** invariant: the same object until the clock's status or speed changes (useSyncExternalStore). */
  readonly getState = () => {
    const { status, speed } = this.clock.getSnapshot();
    if (status !== this.state.status || speed !== this.state.speed) this.state = this.readState();
    return this.state;
  };
  readonly getViewport = () => this.focused.getViewport();

  readonly subscribeTime = (listener: () => void) => this.clock.onTime(listener);
  readonly subscribeSeek = (listener: () => void) => this.clock.onSeek(listener);
  readonly subscribeState = (listener: () => void) => {
    const off = this.clock.subscribe(listener);
    this.focusListeners.add(listener);
    return () => {
      off();
      this.focusListeners.delete(listener);
    };
  };
  readonly subscribeViewport = (listener: () => void) => {
    this.viewportListeners.add(listener);
    return () => void this.viewportListeners.delete(listener);
  };

  private readState(): PlayerState {
    const { status, speed } = this.clock.getSnapshot();
    return { status, speed, skipInactive: false };
  }

  private readonly notifyViewport = () => {
    for (const listener of this.viewportListeners) listener();
  };
}
