import { expect, test, type Page } from "@playwright/test";
import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";
import { expectNoSeriousAxeViolations } from "../support/axe";

const QUESTION = "Check failed refreshes";
const OTHER = "Keyboard selection";
const PHONE = { width: 390, height: 844 };

async function openPlans(page: Page): Promise<void> {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page
    .getByRole("button", { name: /My review/i })
    .first()
    .click();
  await expect(page.getByRole("group", { name: "New plan" })).toBeVisible();
}

async function addQuestion(
  page: Page,
  question: string,
  choice: string,
): Promise<void> {
  const form = page.getByRole("group", { name: "New plan" });
  await form.getByRole("combobox").selectOption({ index: 1 });
  await form.getByRole("textbox").fill(question);
  await form.getByRole("button", { name: choice }).click();
  await expect(page.getByRole("group", { name: question })).toBeVisible();
}

test("two tabs preserve separate decisions and reject a stale clear", async ({
  page,
  context,
}, testInfo) => {
  const phone = await context.newPage();
  await phone.setViewportSize(PHONE);
  await openPlans(page);
  await addQuestion(page, QUESTION, "Revisit");
  await addQuestion(page, OTHER, "Enough for now");
  await openPlans(phone);
  const first = page.getByRole("group", { name: QUESTION });
  const second = phone.getByRole("group", { name: OTHER });
  await expect(
    second.getByRole("button", { name: "Enough for now", pressed: true }),
  ).toBeVisible();
  await expectNoSeriousAxeViolations(phone, testInfo, "Private plans on phone");
  await first.getByRole("button", { name: "Enough for now" }).click();
  await expect(
    first.getByRole("button", { name: "Enough for now", pressed: true }),
  ).toBeVisible();
  const conflict = phone.waitForResponse(
    (res) =>
      res.request().method() === "DELETE" &&
      res.url().includes("/session/plans/"),
  );
  await phone
    .getByRole("group", { name: QUESTION })
    .getByRole("button", { name: "Clear plan" })
    .click();
  expect((await conflict).status()).toBe(409);
  await phone.close();
  await page.reload();
  await openPlans(page);
  await expect(
    first.getByRole("button", { name: "Enough for now", pressed: true }),
  ).toBeVisible();
  await first.getByRole("button", { name: "Clear plan" }).click();
  await expect(first).toHaveCount(0);
  const remaining = page.getByRole("group", { name: OTHER });
  await expect(
    remaining.getByRole("button", { name: "Enough for now", pressed: true }),
  ).toBeVisible();
  await remaining.getByRole("button", { name: "Clear plan" }).click();
  await expect(remaining).toHaveCount(0);
});
