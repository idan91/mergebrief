export const FLASH_MS = 1600;

/**
 * A styling hook written imperatively, since the card's `data-state` is
 * React-owned. Removed after `FLASH_MS`, on a brief switch and on unmount;
 * the card, row and under-row stylesheets animate on it.
 */
export const SCROLL_FLASH_ATTR = "data-scroll-flash";

/**
 * The thread an under-row holds, written by `UnderRow`. A conversation
 * target lands on the row whose value is its thread id.
 */
export const CONVERSATION_THREAD_ATTRIBUTE = "data-conversation-thread";
