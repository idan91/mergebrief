// The API tokens section opens its create form from a button on the
// heading's line. Opening hands focus to the token name; Escape closes the
// form, hands focus back to the button and keeps the draft.
import { expect, test } from "@playwright/test";

import {
  EDGE_TOLERANCE_PX,
  getMiddle,
  getRight,
  readBox,
} from "../support/geometry";
import { clickUntilLanded } from "../support/page";

const DRAFT_NAME = "ci-reviewer-draft";
/** The heading's line is taller than the small button; their middles meet within this. */
const SHARED_LINE_TOLERANCE_PX = 4;

test("the create form opens beside the heading and Escape keeps the draft", async ({
  page,
}) => {
  await page.goto("/settings?tab=tokens");
  const section = page.getByRole("region", { name: "API tokens" });
  const heading = section.getByRole("heading", { level: 2 });
  const opener = section.getByRole("button", { name: "New token" });
  const name = section.getByRole("textbox", { name: /token name/i });

  const headingBox = await readBox(heading);
  const openerBox = await readBox(opener);
  const sectionBox = await readBox(section);
  expect(
    Math.abs(getMiddle(headingBox) - getMiddle(openerBox)),
  ).toBeLessThanOrEqual(SHARED_LINE_TOLERANCE_PX);
  expect(
    Math.abs(getRight(openerBox) - getRight(sectionBox)),
  ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await expect(name).toBeHidden();

  await clickUntilLanded(opener, async () => {
    await expect(name).toBeVisible({ timeout: 500 });
  });
  await expect(name).toBeFocused();
  const closer = section.getByRole("button", { name: "Close form" });
  await expect(closer).toHaveAttribute("aria-expanded", "true");

  await page.keyboard.type(DRAFT_NAME);
  await page.keyboard.press("Escape");
  await expect(name).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(opener).toHaveAttribute("aria-expanded", "false");

  await page.keyboard.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue(DRAFT_NAME);
});
