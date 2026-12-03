export function findRows(table: HTMLElement, threadId: number): void {
  table.querySelector("[data-line-number]"); // reports
  table.querySelectorAll<HTMLElement>('td[data-side="right"]'); // reports
  table.closest(`[data-conversation-thread="${threadId}"]`); // reports
  table.matches('[data-state="closed"]'); // reports
  table.getAttribute("data-line-old"); // reports
  table.hasAttribute(`data-floating-ui-focus-guard`); // reports
}
