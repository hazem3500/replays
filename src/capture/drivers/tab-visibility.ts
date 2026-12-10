/**
 * Makes the page report itself hidden and unfocused, then fires `visibilitychange` and `blur`, the order Chrome sends them
 * when a person leaves a tab. Headless Chrome has no tab strip, so the page is told instead of the tab being switched. Safe to run twice.
 */
export const HIDE_TAB_SCRIPT = `(() => {
  const own = (name, value) => Object.defineProperty(document, name, { configurable: true, get: () => value });
  own('visibilityState', 'hidden');
  own('hidden', true);
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  window.dispatchEvent(new Event('blur'));
})()`;

/** Gives the page its real visibility and focus back, then fires `visibilitychange` and `focus`. */
export const SHOW_TAB_SCRIPT = `(() => {
  delete document.visibilityState;
  delete document.hidden;
  delete document.hasFocus;
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  window.dispatchEvent(new Event('focus'));
})()`;
