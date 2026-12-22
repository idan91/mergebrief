import { expect, test, type Page } from "@playwright/test";
import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";
import { expectNoSeriousAxeViolations } from "../support/axe";

const QUESTION = "Check failed refreshes";
const OTHER = "Keyboard selection";
const PHONE = { width: 390, height: 844 };

/** With nothing saved, a group's menu is the only way to a first question. */
async function askFirstQuestion(page: Page): Promise<void> {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await expect(page.getByRole("button", { name: "My review" })).toHaveCount(0);
  await page
    .getByRole("button", { name: "More for this group" })
    .first()
    .click();
  await page
    .getByRole("menuitem", { name: "Write a private question" })
    .click();
  const form = page.getByRole("group", { name: "New question" });
  await expect(form.getByRole("textbox")).toBeFocused();
  await form.getByRole("textbox").fill(QUESTION);
  await form.getByRole("button", { name: "Revisit" }).click();
  await expect(page.getByRole("group", { name: QUESTION })).toBeVisible();
}

async function openPlans(page: Page): Promise<void> {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.getByRole("button", { name: "My review" }).click();
  const review = page.getByRole("dialog", { name: "My review" });
  await expect(
    review.getByRole("button", { name: "New question" }),
  ).toBeVisible();
  await expect(review.getByRole("textbox")).toHaveCount(0);
  await expect(
    review.getByRole("button", { name: "Reload plans" }),
  ).toHaveCount(0);
}

async function addQuestion(
  page: Page,
  question: string,
  choice: string,
): Promise<void> {
  const add = page.getByRole("button", { name: "New question" });
  await add.click();
  const form = page.getByRole("group", { name: "New question" });
  await expect(form.getByRole("combobox")).toBeFocused();
  await form.getByRole("combobox").selectOption({ index: 1 });
  await form.getByRole("textbox").fill(question);
  await form.getByRole("button", { name: choice }).click();
  await expect(page.getByRole("group", { name: question })).toBeVisible();
  await expect(add).toBeVisible();
}

test("two tabs preserve separate decisions and reject a stale clear", async ({
  page,
  context,
}, testInfo) => {
  const phone = await context.newPage();
  await phone.setViewportSize(PHONE);
  await askFirstQuestion(page);
  await addQuestion(page, OTHER, "Enough for now");
  await openPlans(phone);
  const first = page.getByRole("group", { name: QUESTION });
  const second = phone.getByRole("group", { name: OTHER });
  await expect(
    second.getByRole("button", { name: "Enough for now" }),
  ).toBeVisible();
  await expectNoSeriousAxeViolations(phone, testInfo, "Private plans on phone");
  await first.getByRole("button", { name: "Revisit" }).click();
  await page.getByRole("menuitem", { name: "Enough for now" }).click();
  await expect(
    first.getByRole("button", { name: "Enough for now" }),
  ).toBeVisible();
  const conflict = phone.waitForResponse(
    (res) =>
      res.request().method() === "DELETE" &&
      res.url().includes("/session/plans/"),
  );
  await phone
    .getByRole("group", { name: QUESTION })
    .getByRole("button", { name: "Revisit" })
    .click();
  await phone.getByRole("menuitem", { name: "Clear plan" }).click();
  expect((await conflict).status()).toBe(409);
  await phone.close();
  await page.reload();
  await openPlans(page);
  await expect(
    first.getByRole("button", { name: "Enough for now" }),
  ).toBeVisible();
  await first.getByRole("button", { name: "Enough for now" }).click();
  await page.getByRole("menuitem", { name: "Clear plan" }).click();
  await expect(first).toHaveCount(0);
  const remaining = page.getByRole("group", { name: OTHER });
  await expect(
    remaining.getByRole("button", { name: "Enough for now" }),
  ).toBeVisible();
  await remaining.getByRole("button", { name: "Enough for now" }).click();
  await page.getByRole("menuitem", { name: "Clear plan" }).click();
  await expect(remaining).toHaveCount(0);
});
