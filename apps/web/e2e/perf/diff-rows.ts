import type { Page } from "@playwright/test";

import { waitForColours } from "../support/page";

const MAX_LEADING_CARDS = 10;
const PENDING_TIMEOUT_MS = 60_000;
const ROW_LINE_PX = 22;
const FULL_WIDTH_ROW_PX = 31;
const LINE_TOLERANCE_PX = 1;

export interface LeadingCards {
  /** Cards the window mounted at load, capped at `MAX_LEADING_CARDS`. */
  count: number;
  /** From the last click to no row waiting on its colours. */
  paintMs: number;
}

/** Opens the leading cards the window mounted and waits for their rows to settle. */
export async function openLeadingCards(page: Page): Promise<LeadingCards> {
  const toggles = page.getByTestId("chunk-toggle");
  const count = Math.min(MAX_LEADING_CARDS, await toggles.count());

  for (let index = 0; index < count; index += 1) {
    const toggle = toggles.nth(index);
    const expanded = await toggle.getAttribute("aria-expanded");
    if (expanded !== "true") {
      await toggle.click();
    }
  }

  const clickedAt = Date.now();
  await waitForColours(page, {
    timeout: PENDING_TIMEOUT_MS,
  });

  return { count, paintMs: Date.now() - clickedAt };
}

/** A code row is a whole number of 22px lines; a hunk or note row is 31px. */
export function isRowHeight(height: number): boolean {
  if (Math.abs(height - FULL_WIDTH_ROW_PX) <= LINE_TOLERANCE_PX) {
    return true;
  }

  const lines = Math.round(height / ROW_LINE_PX);
  return (
    lines >= 1 && Math.abs(height - lines * ROW_LINE_PX) <= LINE_TOLERANCE_PX
  );
}
