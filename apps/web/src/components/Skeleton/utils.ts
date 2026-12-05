import {
  FIRST_TOKEN_SPREAD,
  MIN_FIRST_TOKEN,
  MIN_LAST_TOKEN,
  MIN_SECOND_TOKEN,
  MIN_SECOND_TOKEN_SHARE,
  MIN_TOKENED_COLUMNS,
  SECOND_TOKEN_SEED_STRIDE,
  SECOND_TOKEN_SHARE_STEP,
  SECOND_TOKEN_STEPS,
} from "./consts";
import {
  SkeletonSideKinds,
  type SkeletonSide,
  type SkeletonSideKind,
} from "./types";

/** One shine cycle, the sweep plus the pause: tracks `--shine-cycle` in the stylesheet. */
export const SHINE_CYCLE_MS = 1600;

/**
 * The delay that puts a sweep starting at `startedAt` at the point of the
 * cycle a sweep started at `origin` has reached, so both move in step.
 */
export function resolveShineDelay(startedAt: number, origin: number): number {
  const sinceOrigin = startedAt - origin;
  const phase =
    ((sinceOrigin % SHINE_CYCLE_MS) + SHINE_CYCLE_MS) % SHINE_CYCLE_MS;

  return -phase;
}

/**
 * Steps a sweep that started after the first paint into the phase of the
 * ones the server rendered, which start with that paint. Runs on the sweep's
 * first frame, so the band is never seen anywhere else. Writes only: reading
 * style or animations inside a just-mounted `content-visibility: auto` block
 * pins Chrome's sweep to the main thread.
 */
export function alignShine(shine: HTMLElement, startedAt: number): void {
  const firstPaint = performance.getEntriesByName("first-contentful-paint")[0];
  const delay = resolveShineDelay(startedAt, firstPaint?.startTime ?? 0);

  shine.style.setProperty("--shine-delay", `${String(delay)}ms`);
}

/** Token edges for the neutral ink's bar: a keyword, an identifier, the rest. */
function makeBreaks(length: number, seed: number): number[] {
  if (length < MIN_TOKENED_COLUMNS) {
    return [];
  }
  const first = MIN_FIRST_TOKEN + (seed % FIRST_TOKEN_SPREAD);
  const shareStep = (seed * SECOND_TOKEN_SEED_STRIDE) % SECOND_TOKEN_STEPS;
  const share = MIN_SECOND_TOKEN_SHARE + shareStep * SECOND_TOKEN_SHARE_STEP;
  const secondLength = Math.max(MIN_SECOND_TOKEN, Math.round(length * share));
  const second = first + 1 + secondLength;
  const hasThirdToken = second < length - MIN_LAST_TOKEN;
  return hasThirdToken ? [first, second] : [first];
}

/**
 * One side of a diff row: a bar `width` columns wide from its indent, broken
 * into tokens by `seed`, so a row draws the same on every render. An empty
 * side draws no bar.
 */
export function makeSkeletonSide(
  kind: SkeletonSideKind,
  width: number,
  indent: number,
  seed: number,
): SkeletonSide {
  if (kind === SkeletonSideKinds.EMPTY) {
    return { kind, indent: 0, width: 0, breaks: [] };
  }
  const fitted = Math.min(indent, width);
  return {
    kind,
    indent: fitted,
    width,
    breaks: makeBreaks(width - fitted, seed),
  };
}
