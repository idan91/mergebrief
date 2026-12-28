import { expect, test, type Page } from "@playwright/test";
import { HttpMethods, HttpStatuses, type HttpMethod } from "types/http";
import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { gotoSettledBrief } from "../support/page";

const NOTE = "Check failed refreshes";
const PHONE = { width: 390, height: 844 };

function getPanel(page: Page) {
  return page.getByRole("dialog", { name: "Saved for later" });
}

/** The header's button, which shows only while something is saved. */
function getListButton(page: Page) {
  return page.getByRole("button", { name: /^Saved for later, \d/ });
}

function getSaveButtons(page: Page) {
  return page.getByRole("button", { name: /^Save “.+” for later$/ });
}

function getSavedButtons(page: Page) {
  return page.getByRole("button", { name: /^Saved for later: / });
}

function waitForSavedItemWrite(page: Page, method: HttpMethod) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === method &&
      response.url().includes("/session/saved-items/"),
  );
}

test("a reviewer saves a change group, notes why, and removes it", async ({
  page,
}, testInfo) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await expect(getListButton(page)).toHaveCount(0);

  const created = waitForSavedItemWrite(page, HttpMethods.PUT);
  await getSaveButtons(page).first().click();
  expect((await created).status()).toBe(HttpStatuses.OK);
  const note = getPanel(page).getByRole("textbox", { name: "Note (optional)" });
  await expect(note).toBeFocused();
  await expectNoSeriousAxeViolations(page, testInfo, "Saved for later panel");
  await note.fill(NOTE);
  const noted = waitForSavedItemWrite(page, HttpMethods.PUT);
  await note.press("Enter");
  expect((await noted).status()).toBe(HttpStatuses.OK);
  await expect(getPanel(page)).toHaveCount(0);
  await expect(getSavedButtons(page)).toBeFocused();

  await page.setViewportSize(PHONE);
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await getListButton(page).click();
  const list = getPanel(page);
  await expect(list.getByText(NOTE)).toBeVisible();
  await expectNoSeriousAxeViolations(page, testInfo, "Saved list on phone");
  await list.getByRole("button", { name: /^Remove/ }).click();
  await expect(list).toHaveCount(0);
  await expect(getListButton(page)).toHaveCount(0);
  await expect(page.locator("#main-content")).toBeFocused();
});

test("a stale tab cannot remove a change noted in another", async ({
  page,
  context,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const created = waitForSavedItemWrite(page, HttpMethods.PUT);
  await getSaveButtons(page).first().click();
  await created;
  await page.keyboard.press("Escape");

  const stale = await context.newPage();
  await gotoSettledBrief(stale, FIXTURE_ROUTE_REV2);
  await expect(getSavedButtons(stale)).toBeVisible();

  await getSavedButtons(page).click();
  await getPanel(page).getByRole("textbox").fill(NOTE);
  const noted = waitForSavedItemWrite(page, HttpMethods.PUT);
  await getPanel(page).getByRole("button", { name: "Done" }).click();
  await noted;

  await getSavedButtons(stale).click();
  const conflict = waitForSavedItemWrite(stale, HttpMethods.DELETE);
  await getPanel(stale).getByRole("button", { name: "Remove" }).click();
  expect((await conflict).status()).toBe(HttpStatuses.CONFLICT);
  await expect(getPanel(stale).getByRole("alert")).toBeVisible();
  await expect(getPanel(stale).getByRole("textbox")).toHaveValue(NOTE);

  // The failed try read the list again, so a second one starts from it.
  await getPanel(stale).getByRole("button", { name: "Remove" }).click();
  await expect(getListButton(stale)).toHaveCount(0);
});
