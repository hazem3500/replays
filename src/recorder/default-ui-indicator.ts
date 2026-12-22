import { cancelControl } from './default-ui-cancel.ts';
import { element } from './default-ui-dom.ts';
import type { RecorderFormat } from './format.ts';
import type { RecorderMessages } from './messages.ts';
import { startRecordingPulse } from './recording-pulse.ts';
import type { FloatingSurface } from './surface-motion.ts';
import { updateText } from './text-motion.ts';
import type { RecorderUi } from './types.ts';

type IndicatorContext = Parameters<RecorderUi['showIndicator']>[0];

function warningFor(remainingMs: number): 'final' | 'soon' | 'none' {
  if (remainingMs <= 10000) return 'final';
  return remainingMs <= 30000 ? 'soon' : 'none';
}

/**
 * Fills the floating pill with the recording indicator: the pulse, the elapsed time, Stop and, when the recorder
 * offers it, the quiet cancel control after Stop. Returns what to undo when the pill shows something else.
 */
export function mountIndicator(
  { startedAt, maxDurationMs, stop, attestStop, cancel }: IndicatorContext,
  deps: { messages: RecorderMessages; format: RecorderFormat; surface: FloatingSurface },
): () => void {
  const { messages, format } = deps;
  const { content, label, live, shell } = deps.surface;
  label.className = 'message recording-label';
  updateText(label, messages.recording);
  const time = element('span', { className: 'time' });
  updateText(time, format.elapsed(Date.now() - startedAt));
  const dot = element('span', { className: 'dot' });
  dot.setAttribute('aria-hidden', 'true');
  const square = element('span', { className: 'stop-icon' });
  square.setAttribute('aria-hidden', 'true');
  const stopButton = element('button', { type: 'button', className: 'icon-button finish-button', title: messages.stop, onclick: stop }, [
    square,
  ]);
  stopButton.setAttribute('aria-label', messages.stop);
  stopButton.dataset.recorderAction = 'stop';
  const discard = cancel ? cancelControl(messages, cancel, (message) => (live.textContent = message)) : undefined;
  content.append(dot, label, time, stopButton, ...(discard ? [discard.node] : []));
  const stopPulse = startRecordingPulse(dot);
  const releaseStop = attestStop?.(stopButton);
  let warning = 'none';
  const tick = (announce: boolean) => {
    const remaining = maxDurationMs - (Date.now() - startedAt);
    const next = warningFor(remaining);
    shell.dataset.warning = next;
    if (!announce) return;
    if (next !== warning && next !== 'none')
      live.textContent = next === 'final' ? messages.warningFinal({ seconds: 10 }) : messages.warningSoon({ seconds: 30 });
    warning = next;
  };
  tick(false);
  const timer = setInterval(() => {
    updateText(time, format.elapsed(Date.now() - startedAt));
    tick(true);
  }, 1000);
  return () => {
    clearInterval(timer);
    stopPulse();
    discard?.cleanup();
    releaseStop?.();
  };
}
