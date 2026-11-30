import { useEffect, useRef } from 'react';

export function useLoadOnScroll(enabled: boolean, load: () => void) {
  const marker = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!enabled || !marker.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        load();
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, [enabled, load]);
  return marker;
}
