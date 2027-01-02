export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Whether the viewer requests reduced motion. SSR-safe (no `window` → false)
 * and checked at CALL time, not module load: the OS setting can change
 * mid-session.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

const MS_PER_SECOND = 1000;

function readLongestSeconds(list: string): number {
  const seconds = list.split(",").map((part) => Number.parseFloat(part));
  return Math.max(0, ...seconds.filter(Number.isFinite));
}

/** How long the element's own transition runs as styled now, delay included; 0 with none. */
export function readTransitionMs(element: Element): number {
  const style = window.getComputedStyle(element);
  const transitionSeconds =
    readLongestSeconds(style.transitionDuration) +
    readLongestSeconds(style.transitionDelay);
  return transitionSeconds * MS_PER_SECOND;
}
