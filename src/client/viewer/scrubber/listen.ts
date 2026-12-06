export type Off = () => void;

export function on<K extends keyof HTMLElementEventMap>(
  target: HTMLElement,
  type: K,
  listener: (event: HTMLElementEventMap[K]) => void,
): Off {
  target.addEventListener(type, listener);
  return () => target.removeEventListener(type, listener);
}

// why: capture phase on the window, so the scrubber hears pointer and key changes wherever they happen.
export function onWindow<K extends keyof WindowEventMap>(type: K, listener: (event: WindowEventMap[K]) => void): Off {
  window.addEventListener(type, listener, true);
  return () => window.removeEventListener(type, listener, true);
}
