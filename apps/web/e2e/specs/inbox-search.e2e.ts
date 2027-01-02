import { expect, test } from "@playwright/test";

import { collectPageFaults } from "../support/console";
import { clickUntilLanded, waitForFirstLoad } from "../support/page";

const PAYOUT_TITLE = "Let operators pause a payout batch";

test("search text narrows the Inbox and explains a miss", async ({ page }) => {
  const faults = collectPageFaults(page);

  await page.goto("/");
  await waitForFirstLoad(page);
  const field = page.getByRole("searchbox", {
    name: "Search briefs by title or number",
  });
  const titles = page.getByTestId("inbox-row-title");

  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await page.keyboard.type("PAYOUT");
  await expect(titles).toHaveText([PAYOUT_TITLE]);
  await expect(page).toHaveURL(/[?&]q=PAYOUT$/);
  await expect(field).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("");
  await expect(titles).not.toHaveCount(1);
  await expect(page).not.toHaveURL(/q=/);

  await page.goto("/?q=payout&review=new");
  await expect(
    page.getByRole("heading", { name: "No pull requests match in this view" }),
  ).toBeVisible();
  await expect(
    page.getByText("1 more matches with the filters off."),
  ).toBeVisible();
  await clickUntilLanded(
    page.getByRole("button", { name: "Show all matches" }),
    () => expect(titles).toHaveText([PAYOUT_TITLE], { timeout: 1000 }),
  );
  await expect(page).toHaveURL(/q=payout/);
  await expect(page).not.toHaveURL(/review=/);
  // The button left with the miss; focus moved to the field, not the page.
  await expect(field).toBeFocused();

  await field.fill("kubernetes");
  await expect(
    page.getByRole("heading", {
      name: "No pull requests match “kubernetes”",
    }),
  ).toBeVisible();
  // The field's own clear button carries the same name without the words.
  const clearSearch = page.getByRole("button", { name: "Clear search" });
  await clearSearch.filter({ hasText: "Clear search" }).click();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(titles).not.toHaveCount(0);

  expect(faults).toEqual([]);
});
