// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultUi } from './default-ui.ts';
import { must } from './testing.ts';

const root = () => must(document.querySelector('[data-recorder-ui]')?.shadowRoot);
const node = (selector: string) => must(root().querySelector<HTMLElement>(selector));
const cancelButton = () => node('[data-recorder-action=cancel]');

function recording() {
  const ui = createDefaultUi();
  const stop = vi.fn<() => void>();
  const cancel = vi.fn<() => void>();
  ui.showIndicator({ startedAt: Date.now(), maxDurationMs: 600_000, stop, cancel });
  return { ui, stop, cancel };
}

function fakeClock() {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });
}

describe('default recorder cancel control', () => {
  fakeClock();

  it('sits after Stop as a named icon button', () => {
    recording();
    expect(node('[data-recorder-action=stop]').nextElementSibling).toBe(cancelButton());
    expect([cancelButton().getAttribute('aria-label'), cancelButton().title, cancelButton().textContent]).toEqual([
      'Cancel recording',
      'Cancel recording',
      '',
    ]);
  });

  it('is absent when the recorder offers no cancel', () => {
    createDefaultUi().showIndicator({ startedAt: Date.now(), maxDurationMs: 600_000, stop: () => {} });
    expect(root().querySelector('[data-recorder-action=cancel]')).toBeNull();
  });

  it('asks for a second press instead of cancelling on the first', () => {
    const { cancel } = recording();
    cancelButton().click();
    expect(cancel).not.toHaveBeenCalled();
    expect(cancelButton().textContent).toBe('Discard');
    expect(cancelButton().hasAttribute('aria-label')).toBe(false);
    expect(node('[role=status]').textContent).toBe('Press Discard to throw this recording away');
  });

  it('cancels on the second press', () => {
    const { cancel } = recording();
    cancelButton().click();
    vi.advanceTimersByTime(500);
    cancelButton().click();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('ignores the second half of a double click', () => {
    const { cancel } = recording();
    cancelButton().click();
    vi.advanceTimersByTime(150);
    cancelButton().click();
    expect(cancel).not.toHaveBeenCalled();
    expect(cancelButton().textContent).toBe('Discard');
  });

  it('goes back to the quiet icon when nobody confirms', () => {
    const { cancel } = recording();
    cancelButton().click();
    vi.advanceTimersByTime(5000);
    expect([cancelButton().textContent, cancelButton().getAttribute('aria-label')]).toEqual(['', 'Cancel recording']);
    cancelButton().click();
    expect(cancel).not.toHaveBeenCalled();
  });
});

describe('default recorder cancel control while it waits for the second press', () => {
  fakeClock();

  it.each([
    ['Escape', () => cancelButton().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['a click elsewhere on the page', () => document.body.click()],
    ['focus leaving the control', () => cancelButton().dispatchEvent(new FocusEvent('blur'))],
  ])('stands down on %s', (_name, act) => {
    recording();
    cancelButton().click();
    act();
    expect(cancelButton().dataset.armed).toBeUndefined();
  });

  it('stays put while a press that moved focus is still down, so Stop does not move under the pointer', () => {
    recording();
    cancelButton().click();
    dispatchEvent(new Event('pointerdown'));
    cancelButton().dispatchEvent(new FocusEvent('blur'));
    expect(cancelButton().dataset.armed).toBe('true');
    node('[data-recorder-action=stop]').click();
    expect(cancelButton().dataset.armed).toBeUndefined();
  });

  it('keeps Stop working while it waits for the second press', () => {
    const { stop, cancel } = recording();
    cancelButton().click();
    node('[data-recorder-action=stop]').click();
    expect(stop).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus on the control through both presses', () => {
    recording();
    cancelButton().focus();
    cancelButton().click();
    expect(root().activeElement).toBe(cancelButton());
  });

  it('uses the host translations for its name, label and announcement', () => {
    const ui = createDefaultUi({ messages: { cancel: 'Abbrechen', cancelConfirm: 'Verwerfen', cancelConfirmHint: 'Noch einmal' } });
    ui.showIndicator({ startedAt: Date.now(), maxDurationMs: 600_000, stop: () => {}, cancel: () => {} });
    expect(cancelButton().getAttribute('aria-label')).toBe('Abbrechen');
    cancelButton().click();
    expect([cancelButton().textContent, node('[role=status]').textContent]).toEqual(['Verwerfen', 'Noch einmal']);
  });
});
