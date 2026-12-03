/** The line a number cell shows; read back by the line finders. */
export const LINE_NUMBER_SELECTOR = "[data-line-number]";

/** The thread an under-row holds; a `?thread=` link lands on it. */
export const CONVERSATION_THREAD_ATTRIBUTE = "data-conversation-thread";

export function findRows(table: HTMLElement, threadId: number): void {
  table.querySelector(LINE_NUMBER_SELECTOR);
  table.closest(`[${CONVERSATION_THREAD_ATTRIBUTE}="${threadId}"]`);
  table.getAttribute(CONVERSATION_THREAD_ATTRIBUTE);
  table.closest("[inert]");
  table.getAttribute("aria-expanded");
}
