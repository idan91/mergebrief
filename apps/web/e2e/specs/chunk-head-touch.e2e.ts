// On a phone the chunk head stacks the menu over the Viewed box, whose 44px
// touch area would reach up into the menu's row: a tap on the menu's bottom
// edge must still open the menu.
import { expect, test } from "@playwright/test";

import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";

const UPRIGHT_PHONE = { width: 390, height: 844 };
/** From the menu's padding box: two pixels above the Viewed row. */
const MENU_BOTTOM_EDGE = { x: 22, y: 23 };

test.use({ viewport: UPRIGHT_PHONE, hasTouch: true, isMobile: true });

test("a tap on the menu's bottom edge opens the menu, not the Viewed box", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const chunk = page.getByTestId("brief-chunk").first();
  const menu = chunk.locator('button[aria-haspopup="dialog"]');

  await chunk.evaluate((card) => card.scrollIntoView({ block: "center" }));
  await menu.tap({ position: MENU_BOTTOM_EDGE });

  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(chunk.getByRole("checkbox")).not.toBeChecked();
});
