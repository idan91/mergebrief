// A finger needs more room than a mouse: on a coarse pointer the checkbox
// answers a tap anywhere in its 44px area, which no row grows to hold.
import { expect, test } from "@playwright/test";

import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";

/** A point over the label's top edge: outside its box, inside its touch area. */
const TAP_ABOVE_LABEL = { x: 40, y: -6 };

test.use({ hasTouch: true });

test("a tap beside the checkbox, inside its touch area, flips it", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const box = page.getByRole("checkbox", {
    name: "Letter and symbol shortcuts",
  });
  const label = page.locator("label").filter({ has: box });

  await page.keyboard.press("Shift+Slash");
  await expect(box).toBeChecked();
  await label.tap({ position: TAP_ABOVE_LABEL });

  await expect(box).not.toBeChecked();
});
