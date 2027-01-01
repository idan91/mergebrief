// Escape on the sidebar's own toggle, whose tooltip swallows the key that
// closes it. Which widths put the sidebar on top of the change groups is
// layout, so jsdom cannot judge either case.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";

/** The sidebar lies on top of the change groups. */
const COVERING_VIEWPORT = { width: 1440, height: 900 };
/** The sidebar has a column of its own beside them. */
const BESIDE_VIEWPORT = { width: 1728, height: 900 };

const CALLOUT = "[data-callout]";

/**
 * Opens the sidebar by pointer and resolves with its toggle's tooltip showing.
 * The click that opens it sends the tooltip away, and the toggle stays under
 * the pointer, so the pointer leaves and comes back for the next one.
 */
async function openSidebar(page: Page): Promise<Locator> {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const expand = page.getByRole("button", { name: "Expand sidebar" });
  await expand.hover();
  await expect(
    page.locator(CALLOUT, { hasText: "Expand sidebar" }),
  ).toBeVisible();
  await expand.click();
  const toggle = page.getByRole("button", { name: "Collapse sidebar" });
  await expect(toggle).toBeFocused();
  await expect(page.locator(CALLOUT, { hasText: "sidebar" })).toHaveCount(0);

  await page.mouse.move(0, 0);
  await toggle.hover();
  const tooltip = page.locator(CALLOUT, {
    hasText: "Collapse sidebar",
  });
  await expect(tooltip).toBeVisible();
  return tooltip;
}

test("one Escape closes the sidebar that covers the change groups", async ({
  page,
}) => {
  await page.setViewportSize(COVERING_VIEWPORT);
  const tooltip = await openSidebar(page);

  await page.keyboard.press("Escape");

  const toggle = page.getByRole("button", { name: "Expand sidebar" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  await expect(tooltip).toBeHidden();

  // The stored choice is still open: a window with room for it shows it.
  await page.setViewportSize(BESIDE_VIEWPORT);
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await expect(
    page.getByRole("button", { name: "Collapse sidebar" }),
  ).toHaveAttribute("aria-expanded", "true");
});

test("beside the change groups, the first Escape closes only the tooltip", async ({
  page,
}) => {
  await page.setViewportSize(BESIDE_VIEWPORT);
  const tooltip = await openSidebar(page);

  await page.keyboard.press("Escape");

  await expect(tooltip).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Collapse sidebar" }),
  ).toHaveAttribute("aria-expanded", "true");
});
