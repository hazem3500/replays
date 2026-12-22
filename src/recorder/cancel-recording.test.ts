// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRecorder } from './recorder.ts';
import { RELOAD_FLAG_KEY } from './reload-flag.ts';
import { createFakeRrweb, createFakeTransport } from './testing/fakes.ts';
import type { RecorderOptions, RecorderUi } from './types.ts';

type Indicator = Parameters<RecorderUi['showIndicator']>[0];

function harness(options: Partial<RecorderOptions> = {}) {
  const shown: Indicator[] = [];
  const hide = vi.fn<() => void>();
  const dismiss = vi.fn<() => void>();
  const transport = createFakeTransport();
  const rrweb = createFakeRrweb();
  const ui: RecorderUi = {
    requestConsent: () => Promise.resolve(true),
    showIndicator: (context) => {
      shown.push(context);
      return hide;
    },
    confirmUpload: () => Promise.resolve({ confirmed: true }),
    dismiss,
  };
  const recorder = createRecorder({ upload: transport.upload, loadRrweb: rrweb.load, activation: () => true, ui, ...options });
  const recordingStarted = () => vi.waitFor(() => expect(recorder.getState().status).toBe('recording'));
  return { recorder, transport, rrweb, shown, hide, dismiss, recordingStarted };
}

describe('cancelling a recording from the indicator', () => {
  afterEach(() => sessionStorage.clear());

  it('offers cancel to the indicator', async () => {
    const { recorder, shown, recordingStarted } = harness();
    void recorder.request();
    await recordingStarted();
    expect(shown[0]?.cancel).toBeTypeOf('function');
  });

  it('returns to idle and resolves the request with nothing', async () => {
    const { recorder, shown, recordingStarted } = harness();
    const done = recorder.request();
    await recordingStarted();
    shown[0]?.cancel?.();
    await expect(done).resolves.toBeUndefined();
    expect(recorder.getState()).toEqual({ status: 'idle' });
  });

  it('uploads nothing, with or without a review step', async () => {
    for (const review of [true, false]) {
      const { recorder, shown, transport, rrweb, recordingStarted } = harness({ prompts: { consent: false, review } });
      const done = recorder.request();
      await recordingStarted();
      rrweb.emit({ type: 3, timestamp: Date.now() + 1000, data: {} });
      shown[0]?.cancel?.();
      await done;
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(transport.reports).toHaveLength(0);
    }
  });

  it('hides the indicator and dismisses the surface', async () => {
    const { recorder, shown, hide, dismiss, recordingStarted } = harness();
    void recorder.request();
    await recordingStarted();
    shown[0]?.cancel?.();
    expect(hide).toHaveBeenCalledOnce();
    expect(dismiss).toHaveBeenCalled();
  });

  it('stops capturing the page', async () => {
    const { recorder, shown, recordingStarted } = harness({ capture: { network: 'headers' } });
    const pageFetch = globalThis.fetch;
    void recorder.request();
    await recordingStarted();
    shown[0]?.cancel?.();
    expect(globalThis.fetch).toBe(pageFetch);
  });
});

describe('recording again after a cancel', () => {
  afterEach(() => sessionStorage.clear());

  it('lets a new recording start straight away and sends only that one', async () => {
    const { recorder, shown, transport, rrweb, recordingStarted } = harness({ prompts: { consent: false, review: false } });
    const first = recorder.request();
    await recordingStarted();
    shown[0]?.cancel?.();
    await first;
    void recorder.request();
    await vi.waitFor(() => expect(shown).toHaveLength(2));
    rrweb.emit({ type: 3, timestamp: Date.now() + 1000, data: {} });
    shown[1]?.stop();
    await vi.waitFor(() => expect(transport.reports).toHaveLength(1));
  });

  it('does nothing when called after its recording has ended', async () => {
    const { recorder, shown, transport, rrweb, recordingStarted } = harness({ prompts: { consent: false, review: false } });
    void recorder.request();
    await recordingStarted();
    rrweb.emit({ type: 3, timestamp: Date.now() + 1000, data: {} });
    shown[0]?.stop();
    shown[0]?.cancel?.();
    await vi.waitFor(() => expect(transport.reports).toHaveLength(1));
  });

  it('cancels a recording resumed after a reload and leaves no resume flag behind', async () => {
    sessionStorage.setItem(
      RELOAD_FLAG_KEY,
      JSON.stringify({ exp: Date.now() + 20_000, choice: { privacy: 'text-masked', performance: true } }),
    );
    const { recorder, shown, transport, recordingStarted } = harness({
      privacy: { sanitize: false, blockMedia: false },
      capture: { performance: true },
      choices: { diagnostics: true, privacy: ['text-masked', 'masked'], remember: false },
    });
    await recordingStarted();
    shown[0]?.cancel?.();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect([recorder.getState().status, transport.reports.length, sessionStorage.getItem(RELOAD_FLAG_KEY)]).toEqual(['idle', 0, null]);
    expect(Object.keys(sessionStorage)).toEqual([]);
  });
});
