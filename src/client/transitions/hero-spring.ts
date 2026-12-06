/** The ease-out every shared picture glides on between the library and a viewer: a fast start that lands softly. */
const HERO_EASE = [0.23, 1, 0.32, 1] as const;

/**
 * The one timing every shared picture rides between the library and a viewer, the same both ways.
 * why: a 520 ms bouncy spring made opening a run feel slow; an ease-out under 180 ms reads as instant and still shows
 * where the picture went.
 */
export const heroGlide = () => ({ duration: 0.18, ease: HERO_EASE }) as const;

/** How long the source lingers under the opaque destination before it lets go of any edge the destination misses. */
const SOURCE_RELEASE = 0.04;

/**
 * The flying picture's two layers. The destination fades in over the source early in the glide while the source stays
 * opaque beneath it, and only then lets go.
 * invariant: a hero is never partly see-through. Fading both layers at once covered only 75 % at the midpoint, so the
 * page behind flashed through every flying suite sheet.
 */
export function heroLayers(returning: boolean) {
  const delay = returning ? 0.02 : 0.04;
  const duration = 0.1;
  const end = delay + duration;
  return {
    source: {
      keyframes: { opacity: [1, 1, 0] },
      options: { duration: end + SOURCE_RELEASE, times: [0, end / (end + SOURCE_RELEASE), 1], ease: 'linear' as const },
    },
    destination: { keyframes: { opacity: [0, 1] }, options: { delay, duration } },
  };
}
