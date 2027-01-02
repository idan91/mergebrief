// Picks from the sidebar while it lies on top of the change groups, which is
// layout that jsdom cannot judge.
import { expect, test } from "@playwright/test";

import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { readBox } from "../support/geometry";
import { gotoSettledBrief } from "../support/page";

/** Left of the sidebar, over the change groups it does not cover. */
const BESIDE_PANEL_PX = 40;

test("the sidebar outlasts two picks and closes on a page click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  const panel = page.locator("#sidebar-panel");
  const second = panel.getByRole("button", { name: /Index risk flags/ });
  const last = panel.getByRole("button", { name: /Unattributed remainder/ });

  await second.click();
  await expect(second).toHaveAttribute("aria-current", "true");
  await last.click();
  await expect(last).toHaveAttribute("aria-current", "true");

  const panelBox = await readBox(panel);
  await page.mouse.click(
    panelBox.x - BESIDE_PANEL_PX,
    panelBox.y + panelBox.height / 2,
  );
  await expect(
    page.getByRole("button", { name: "Expand sidebar" }),
  ).toBeVisible();
});
