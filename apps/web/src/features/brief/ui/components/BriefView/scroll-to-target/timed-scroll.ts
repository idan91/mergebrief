import { KEY_SCROLL_EASING } from "./engine/consts";

/** Halvings that find the curve's parameter: 20 bring it within a millionth. */
const EASING_SOLVE_STEPS = 20;

const [TIME_1, SHARE_1, TIME_2, SHARE_2] = KEY_SCROLL_EASING;

let stopRunning: (() => void) | undefined;

/** One coordinate of a cubic Bézier from 0 to 1, at `parameter` along the curve. */
function sampleCurve(first: number, second: number, parameter: number): number {
  const rest = 1 - parameter;
  const firstPull = 3 * rest * rest * parameter * first;
  const secondPull = 3 * rest * parameter * parameter * second;
  const coordinate = firstPull + secondPull + parameter * parameter * parameter;

  return coordinate;
}

export function easeTimedScroll(progress: number): number {
  if (progress <= 0) {
    return 0;
  }
  if (progress >= 1) {
    return 1;
  }
  // The curve's time coordinate only rises, so halving brackets its parameter.
  let low = 0;
  let high = 1;
  for (let step = 0; step < EASING_SOLVE_STEPS; step += 1) {
    const middle = (low + high) / 2;
    if (sampleCurve(TIME_1, TIME_2, middle) < progress) {
      low = middle;
    } else {
      high = middle;
    }
  }

  return sampleCurve(SHARE_1, SHARE_2, (low + high) / 2);
}

export function isTimedScrollRunning(): boolean {
  return stopRunning !== undefined;
}

export function stopTimedScroll(): void {
  stopRunning?.();
  stopRunning = undefined;
}

/**
 * Scrolls the page to `top` over `durationMs`, eased. The browser times a
 * smooth scroll by its distance; this one takes as long however far it goes.
 * One runs at a time: the next starts from wherever the last one got to.
 */
export function startTimedScroll(top: number, durationMs: number): void {
  stopTimedScroll();
  const from = window.scrollY;
  const startedAt = performance.now();
  let frame = 0;
  const step = (now: number) => {
    const progress = (now - startedAt) / durationMs;
    window.scrollTo({
      top: from + (top - from) * easeTimedScroll(progress),
      behavior: "instant",
    });
    if (progress < 1) {
      frame = window.requestAnimationFrame(step);
      return;
    }
    stopRunning = undefined;
  };
  frame = window.requestAnimationFrame(step);
  stopRunning = () => {
    window.cancelAnimationFrame(frame);
  };
}
