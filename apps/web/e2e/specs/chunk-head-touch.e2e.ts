// On a phone the chunk head stacks the menu over the Viewed box, whose 44px
// touch area would reach up into the menu's row: a tap on the menu's bottom
// edge must still open the menu. Sideways the head is one row, so the box
// keeps its whole touch area.
import { expect, test } from "@playwright/test";

import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";

const UPRIGHT_PHONE = { width: 390, height: 844 };
/** From the menu's padding box: two pixels above the Viewed row. */
const MENU_BOTTOM_EDGE = { x: 22, y: 29 };

/**
 * How far the page sits off the pixel grid. Text above the chunk rarely ends
 * on a whole pixel, and the browser rounds the tap and the Viewed box's clip
 * each their own way, so the tap is tried at every quarter.
 */
const PIXEL_PHASES = [0, 0.25, 0.5, 0.75] as const;

const SIDEWAYS_PHONE = { width: 844, height: 390 };
/** How far above the Viewed label a sideways tap lands, inside its 44px touch area. */
const ABOVE_VIEWED_LABEL_PX = 8;
/** Long enough for the hit check to settle, short enough to fail fast. */
const HIT_CHECK_TIMEOUT_MS = 5000;

test.use({ viewport: UPRIGHT_PHONE, hasTouch: true, isMobile: true });

test.describe("sideways", () => {
  test.use({ viewport: SIDEWAYS_PHONE });

  // A trial tap runs the hit-target check and stops short of the tap: this
  // project shares its fixture, and a checked box would change the Inbox
  // for other specs.
  test("a tap just above the Viewed label would land on the box", async ({
    page,
  }) => {
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    await page.getByRole("button", { name: "Next chunk" }).tap();
    const chunk = page.getByTestId("brief-chunk").first();
    const viewed = chunk.locator("label", { has: page.getByRole("checkbox") });

    const box = await viewed.boundingBox();
    await viewed.tap({
      position: { x: (box?.width ?? 0) / 2, y: -ABOVE_VIEWED_LABEL_PX },
      trial: true,
      timeout: HIT_CHECK_TIMEOUT_MS,
    });

    await expect(chunk.getByRole("checkbox")).not.toBeChecked();
  });
});

for (const phase of PIXEL_PHASES) {
  test(`a tap on the menu's bottom edge opens the menu ${String(phase)}px off the grid`, async ({
    page,
  }) => {
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const chunk = page.getByTestId("brief-chunk").first();
    const menu = chunk.locator('button[aria-haspopup="dialog"]');

    await page.evaluate((offset) => {
      document.body.style.paddingBlockStart = `${String(offset)}px`;
    }, phase);
    await chunk.evaluate((card) => card.scrollIntoView({ block: "center" }));
    await menu.tap({ position: MENU_BOTTOM_EDGE });

    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(chunk.getByRole("checkbox")).not.toBeChecked();
  });
}
