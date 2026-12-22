import { element } from './default-ui-dom.ts';
import { icon } from './default-ui-icons.ts';
import type { RecorderMessages } from './messages.ts';

/** How long the armed control waits for the second press before it goes quiet again. */
const ARMED_MS = 5000;
/** A second press this soon after the first is the tail of a double click, not a decision. */
const GUARD_MS = 400;

export type CancelControl = { node: HTMLButtonElement; cleanup: () => void };

/**
 * The recording pill's quiet cancel control. The first press arms it: the icon becomes a labelled button in the same
 * place, so the pointer and focus are already on it. A second press throws the recording away. It goes quiet again
 * after a few seconds, on Escape, when focus leaves it and on a press anywhere else, so one stray click never loses a
 * recording.
 */
export function cancelControl(
  messages: Pick<RecorderMessages, 'cancel' | 'cancelConfirm' | 'cancelConfirmHint'>,
  cancel: () => void,
  announce: (message: string) => void,
): CancelControl {
  const glyph = icon('close');
  const label = element('span', { className: 'cancel-label' }, [messages.cancelConfirm]);
  const node = element('button', { type: 'button', className: 'icon-button cancel-button', title: messages.cancel }, [glyph]);
  node.dataset.recorderAction = 'cancel';
  node.setAttribute('aria-label', messages.cancel);
  let armedAt: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pressing = false;
  const onPress = (event: Event) => {
    pressing = event.type === 'pointerdown';
  };
  // why: it stands down on the click, never on the press. Standing down narrows the pill, which would move Stop out
  // from under a pointer that is still down and swallow a press on Stop.
  const onClickElsewhere = (event: Event) => {
    if (!event.composedPath().includes(node)) disarm();
  };
  const listen = (change: typeof addEventListener) => {
    change('click', onClickElsewhere, true);
    for (const type of ['pointerdown', 'pointerup', 'pointercancel']) change(type, onPress, true);
  };
  const disarm = () => {
    if (armedAt === undefined) return;
    armedAt = undefined;
    clearTimeout(timer);
    listen(removeEventListener);
    delete node.dataset.armed;
    node.title = messages.cancel;
    node.setAttribute('aria-label', messages.cancel);
    node.replaceChildren(glyph);
  };
  const arm = () => {
    armedAt = Date.now();
    pressing = false;
    node.dataset.armed = 'true';
    node.title = messages.cancelConfirmHint;
    // why: once the label is on screen it is the control's name.
    node.removeAttribute('aria-label');
    node.replaceChildren(label);
    announce(messages.cancelConfirmHint);
    listen(addEventListener);
    timer = setTimeout(disarm, ARMED_MS);
  };
  node.addEventListener('click', () => {
    if (armedAt === undefined) {
      arm();
      return;
    }
    if (Date.now() - armedAt < GUARD_MS) return;
    disarm();
    cancel();
  });
  node.addEventListener('keydown', (event) => {
    // why: a held Enter repeats the press, which would arm and confirm in one go.
    if (event.repeat) event.preventDefault();
    if (event.key !== 'Escape' || armedAt === undefined) return;
    event.stopPropagation();
    disarm();
  });
  node.addEventListener('blur', () => {
    if (!pressing) disarm();
  });
  return { node, cleanup: disarm };
}
