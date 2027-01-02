import type { CalloutRestPolicy } from "./types";

/** A pointer resting on a control this long earns its callout; focus shows it at once. */
export const CALLOUT_HOVER_DELAY_MS = 350;

/** A tooltip's rule: the page may scroll under it, open or still waiting. */
export const STAYS_THROUGH_PAGE_SCROLL: CalloutRestPolicy = {
  closesOnPageScroll: false,
};

/** An anchored panel's rule: it would follow its anchor a frame late. */
export const CLOSES_ON_PAGE_SCROLL: CalloutRestPolicy = {
  closesOnPageScroll: true,
};

/** After a callout leaves, the next one opens this soon with no delay and no entrance. */
export const CALLOUT_WARM_MS = 600;

/** Matches a callout's floating root: focus or a scroll inside it, its own scroller included, is not one outside. */
export const CALLOUT_ROOT_SELECTOR = "[data-callout]";

/** Where floating-ui's portal keeps a tabbable's own tabindex while it parks it at -1 with focus outside. */
export const PARKED_TABINDEX_ATTRIBUTE = "data-tabindex";

/** Matches floating-ui's portal node, the container it parks and restores. */
export const FLOATING_PORTAL_SELECTOR = "[data-floating-ui-portal]";

/** floating-ui's mark on the focus guards around a callout's panel; focus landing on one has not left the callout. */
export const FOCUS_GUARD_ATTRIBUTE = "data-floating-ui-focus-guard";

/** The scrollable region containing a trigger’s accessible description. */
export const CALLOUT_CONTENT_SELECTOR = "[data-callout-content]";
export const FALLBACK_LINE_HEIGHT_PX = 20;
