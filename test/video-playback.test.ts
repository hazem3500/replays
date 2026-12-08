// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';

import { createReplayPlayback, type ReplayPlayback } from '../src/client/playback/index.ts';
import type { ReplayBundle } from '../src/shared/model.ts';

const owned: ReplayPlayback[] = [];

function videoRecording(): ReplayBundle {
  return {
    meta: {
      id: 'simulator-run',
      title: 'Simulator run',
      url: 'app://focus/timer',
      capturedAt: '2026-12-07T00:00:00.000Z',
      duration: 4000,
      viewport: { width: 393, height: 852 },
      eventCount: 0,
      version: 1,
      videoFile: 'session.mp4',
    },
    events: [],
    steps: [{ at: 1500, kind: 'click', label: 'Start the timer' }],
    console: [{ at: 1600, level: 'log', message: 'timer started' }],
    network: [],
  };
}

function mounted(video = 'blob:simulator-run') {
  const playback = createReplayPlayback(videoRecording(), { video });
  owned.push(playback);
  const root = document.createElement('div');
  document.body.append(root);
  const unmount = playback.mount(root);
  const element = root.querySelector('video');
  if (!element) throw new Error('no video was mounted');
  return { playback, root, element, unmount };
}

describe('video replay playback', () => {
  afterEach(() => {
    for (const playback of owned.splice(0)) playback.destroy();
    document.body.replaceChildren();
  });

  it('mounts the MP4 at the recorded viewport instead of an rrweb page', () => {
    const { root, element, playback } = mounted();
    expect([element.getAttribute('src'), element.width, element.height, root.querySelector('iframe')]).toEqual([
      'blob:simulator-run',
      393,
      852,
      null,
    ]);
    expect(playback.getSnapshot().duration).toBe(4000);
  });

  it('moves the video to a paused seek on the replay clock', () => {
    const { element, playback } = mounted();
    playback.actions.seek(1500);
    expect(element.currentTime).toBe(1.5);
  });

  it('plays the video at the chosen speed', () => {
    const { element, playback } = mounted();
    playback.actions.setSpeed(2);
    expect(element.playbackRate).toBe(2);
  });

  it('ends playback at the replay length when the video ends', () => {
    const { element, playback } = mounted();
    playback.actions.play();
    element.dispatchEvent(new Event('ended'));
    expect([playback.getSnapshot().state.status, playback.getSnapshot().time]).toEqual(['ended', 4000]);
  });

  it('follows the video clock and pauses a video that runs past the replay length', async () => {
    const { element, playback } = mounted();
    playback.actions.play();
    element.currentTime = 4.5;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect([playback.getSnapshot().state.status, playback.getSnapshot().time, element.paused]).toEqual(['ended', 4000, true]);
  });

  it('ends instead of restarting when play starts past the end of a shorter MP4', async () => {
    const { element, playback } = mounted();
    Object.defineProperty(element, 'duration', { value: 3.9 });
    playback.actions.seek(3950);
    playback.actions.play();
    await Promise.resolve();
    expect([playback.getSnapshot().state.status, playback.getSnapshot().time, element.paused]).toEqual(['ended', 4000, true]);
  });

  it('stops playing and says so when the MP4 cannot be loaded', () => {
    const { root, element, playback } = mounted();
    playback.actions.play();
    element.dispatchEvent(new Event('error'));
    expect([playback.getSnapshot().state.status, root.querySelector('[role="status"]')?.textContent]).toEqual([
      'paused',
      "This replay's video could not be loaded.",
    ]);
  });

  it('stays paused when play is pressed after the MP4 failed', () => {
    const { element, playback } = mounted();
    element.dispatchEvent(new Event('error'));
    playback.actions.play();
    expect(playback.getSnapshot().state.status).toBe('paused');
  });

  it('releases the video when the mount is cleaned up', () => {
    const { root, element, unmount } = mounted();
    unmount();
    expect([root.childElementCount, element.hasAttribute('src')]).toEqual([0, false]);
  });

  it('refuses a video replay without the URL of its MP4', () => {
    expect(() => createReplayPlayback(videoRecording())).toThrow(/options\.video/);
  });
});
