import { ScrollPlacements, type ScrollPlacement } from "./types";

/** Frames to wait for a window-jumped target to mount (~1.5s at 60Hz). */
export const MOUNT_POLL_FRAMES = 90;

/** Frames a placed target stays watched (~5s at 60Hz): a windowed list's late measurements move it. */
export const WATCH_FRAMES = 300;

/** Consecutive still frames that count as "scroll stopped". */
export const SETTLE_FRAMES = 3;

/** Below this miss, no correction: a nudge would read as jitter. */
export const CORRECTION_THRESHOLD_PX = 8;

/** A placed target within this of its placed document offset has stayed put: sub-pixel drift is not a move. */
export const PLACED_DRIFT_PX = 1;

/** Past this many viewports away a jump is instant: measurement adjustments cancel a smooth one. */
export const FAR_JUMP_VIEWPORTS = 3;

export const KEY_SCROLL_DURATION_MS = 160;

/**
 * The `--ease-out` curve's control points, copied: JavaScript cannot read
 * the token. timed-scroll.stylesheet.test.ts compares.
 */
export const KEY_SCROLL_EASING = [0.23, 1, 0.32, 1] as const;

/** An under-stack scroll waits for the focus pill to mount before it measures. */
export const PLACEMENT_DEFER_FRAMES: Record<ScrollPlacement, number> = {
  [ScrollPlacements.VIEWPORT_TOP]: 0,
  [ScrollPlacements.UNDER_STACK]: 2,
  [ScrollPlacements.READING_BAND]: 0,
};

export const PLACEMENT_BLOCKS: Record<ScrollPlacement, ScrollLogicalPosition> =
  {
    [ScrollPlacements.VIEWPORT_TOP]: "start",
    [ScrollPlacements.UNDER_STACK]: "start",
    [ScrollPlacements.READING_BAND]: "center",
  };

/** The scroll gap token's declared default, read where the page carries no value. */
export const CHUNK_SCROLL_GAP_PX = 40;

// A smooth scroll action can take a few frames to start; stillness before
// it has moved is not rest. Past this many frames it is not coming.
export const SCROLL_START_FRAMES = 12;

/** User inputs that abort an in-flight scroll to target; a click or drag in the target card counts. */
export const SCROLL_ABORT_EVENTS = [
  "popstate",
  "wheel",
  "touchstart",
  "touchmove",
  "keydown",
  "pointerdown",
] as const;

/**
 * Marks chrome that steers the page, such as a stepper's bar. A press inside
 * it leaves a scroll in flight running, so a chunk it names stays the chunk
 * the page is going to. `LandscapeRow` and `PhoneBar` write it.
 */
export const SCROLL_STEERING_SELECTOR = "[data-scroll-steering]";

/** The abort events that count as a press; a wheel, drag or key on steering chrome still aborts. */
export const SCROLL_STEERING_PRESSES: ReadonlySet<string> = new Set([
  "pointerdown",
  "touchstart",
]);

/**
 * The chunk keys. One pressed mid-scroll leaves the scroll running: a press
 * that names another chunk replaces it, and a press at the first or last
 * chunk names none, so the page still reaches the chunk it was going to.
 */
export const SCROLL_STEERING_KEYS: ReadonlySet<string> = new Set(["j", "k"]);

/**
 * The panel key, without Shift. It opens or closes the sidebar or the focus
 * panel and starts no scroll, so a scroll in flight runs on to its chunk.
 */
export const SCROLL_PANEL_KEYS: ReadonlySet<string> = new Set(["s"]);

/** A modifier pressed by itself moves nothing, and the chord it opens may steer. */
export const SCROLL_MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
]);

/**
 * The keys the browser itself moves the page on: the scrolling keys, and Tab,
 * which brings the next focus into view. Any other key moves nothing, so a
 * timed scroll runs on through it.
 */
export const PAGE_MOVING_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
  "Tab",
]);

/** Air between a corrected head and the pinned stack. */
export const ROW_SCROLL_GAP_PX = 16;
/** Where a corrected row's top rests, as a share of the band below the stack. */
export const ROW_SCROLL_BAND_SHARE = 1 / 3;
