import { DiffRowOrigins } from "@web/utils/diffTokens/types";

/** A line borrowed from the full brief; `DiffRows` and `SplitRows` write both attributes. */
const GUEST_LINE_SELECTOR = `[data-line-origin="${DiffRowOrigins.GUEST}"][data-line-kind]`;

/** The diff row borrowed from the full brief that shows `content`. */
export function findGuestRow(
  container: HTMLElement,
  content: string,
): HTMLElement {
  const rows = Array.from(
    container.querySelectorAll<HTMLElement>(GUEST_LINE_SELECTOR),
  );
  const row = rows.find((candidate) =>
    candidate.textContent?.includes(content),
  );
  if (row === undefined) {
    throw new Error(`no guest row shows ${content}`);
  }
  return row;
}
