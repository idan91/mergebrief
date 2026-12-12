// The page a separate-window sign-in ends on, through the real server: its
// outcome, nothing of the app, and nothing echoed from the address.
import { expect, test } from "@playwright/test";

import { expectNoSeriousAxeViolations } from "../support/axe";
import { collectPageFaults } from "../support/console";

const END_PATH = "/sign-in/end";
const UNFINISHED_HEADING = "This window has finished";

test("a finished sign-in shows its outcome and nothing of the app", async ({
  page,
}, testInfo) => {
  const faults = collectPageFaults(page);

  const response = await page.goto(`${END_PATH}?outcome=signed-in`);
  expect(response?.status()).toBe(200);

  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: "You're signed in" }),
  ).toBeVisible();
  await expect(page).toHaveTitle("You're signed in · MergeBrief");
  await expect(page.getByRole("banner")).toHaveCount(0);
  await expect(main.getByRole("link")).toHaveCount(0);
  await expectNoSeriousAxeViolations(page, testInfo, "sign-in-end");
  expect(faults).toEqual([]);
});

test("an outcome the page does not know renders the neutral page", async ({
  page,
}) => {
  const faults = collectPageFaults(page);

  const response = await page.goto(
    `${END_PATH}?outcome=%3Cscript%3Ealert(1)%3C%2Fscript%3E`,
  );
  expect(response?.status()).toBe(200);

  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { level: 1, name: UNFINISHED_HEADING }),
  ).toBeVisible();
  await expect(page).toHaveTitle(`${UNFINISHED_HEADING} · MergeBrief`);
  await expect(main).not.toContainText("alert");
  expect(faults).toEqual([]);
});

test("an outcome named like an object member renders the neutral page", async ({
  page,
}) => {
  const faults = collectPageFaults(page);

  const response = await page.goto(`${END_PATH}?outcome=toString`);
  expect(response?.status()).toBe(200);

  await expect(
    page
      .getByRole("main")
      .getByRole("heading", { level: 1, name: UNFINISHED_HEADING }),
  ).toBeVisible();
  expect(faults).toEqual([]);
});
