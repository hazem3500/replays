/**
 * Says `message` to screen readers without showing anything: for feedback that only matters to someone who cannot see
 * the playhead stay put, such as a chapter key pressed at the run's last chapter.
 */
export function announce(message: string) {
  if (typeof document === 'undefined') return;
  let region = document.querySelector<HTMLElement>('[data-announcer]');
  if (!region) {
    region = document.createElement('div');
    region.className = 'visually-hidden';
    region.setAttribute('aria-live', 'polite');
    region.dataset.announcer = '';
    document.body.append(region);
  }
  const target = region;
  // why: the same sentence twice in a row is only read again when the text actually changes.
  target.textContent = '';
  requestAnimationFrame(() => {
    target.textContent = message;
  });
}
