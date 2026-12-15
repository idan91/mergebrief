// Signed in with rows: the Inbox lists both installations and the viewer's
// URL row from one page, folds the rows that need the reviewer above the
// rest, marks each row's review state, and prints a status only when it is
// not Open. The URL row is read live before the list answers.
import { expect, test, type Locator } from "@playwright/test";

import { FIXTURE_PR_TITLE } from "../fixtures/ids";
import { INBOX_BEHIND_ROW, INBOX_ROWS } from "../fixtures/inbox";
import { collectPageFaults } from "../support/console";
import { readBox, getMiddle, EDGE_TOLERANCE_PX } from "../support/geometry";
import { waitForFirstLoad } from "../support/page";

const [fresh, changed, inProgress, reviewed, yours] = INBOX_ROWS;

test("the Inbox folds, marks and prints status only when not Open", async ({
  page,
}) => {
  const faults = collectPageFaults(page);

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Briefs · MergeBrief");

  // The personal line counts every row above the fold and names their states.
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "5 pull requests need your attention",
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "1 changed since you reviewed it, 3 are new, 1 in progress.",
    ),
  ).toBeVisible();

  // Rows above the fold in the server's order (most recently updated first),
  // then the quiet line, then the reviewed row and the viewer's own.
  const rows = page.getByTestId("inbox-row");
  await expect(rows).toHaveCount(INBOX_ROWS.length + 2);
  const order = await rows.getByTestId("inbox-row-title").allInnerTexts();
  // The URL row was read live a moment ago, so it is the most recently updated.
  expect(order.slice(0, 4)).toEqual([
    FIXTURE_PR_TITLE,
    fresh?.title,
    changed?.title.replaceAll("`", ""),
    inProgress?.title,
  ]);
  // The behind row is new too, read live but last touched twelve hours ago.
  // The rows after these belong to the specs that erase or archive them.
  expect(order.slice(4, 7)).toEqual([
    INBOX_BEHIND_ROW.title,
    reviewed?.title,
    yours?.title,
  ]);
  await expect(page.getByText("Not waiting on you")).toBeVisible();

  // The row link names the state before the title.
  await expect(
    rows.nth(0).getByRole("link", { name: /^New\. Open\./ }),
  ).toBeAttached();
  await expect(
    rows.nth(1).getByRole("link", { name: /^New\. Open\./ }),
  ).toBeAttached();
  await expect(
    rows
      .nth(2)
      .getByRole("link", { name: /^Updated since your review\. Open\./ }),
  ).toBeAttached();
  await expect(
    rows.nth(3).getByRole("link", { name: /^In progress\. Open\./ }),
  ).toBeAttached();
  await expect(
    rows.nth(4).getByRole("link", { name: /^New\. Open\./ }),
  ).toBeAttached();
  await expect(
    rows.nth(5).getByRole("link", { name: /^Reviewed\. Draft\./ }),
  ).toBeAttached();
  await expect(
    rows.nth(6).getByRole("link", { name: /^Yours\. Open\./ }),
  ).toBeAttached();

  // Status only when it is not Open: the draft row prints Draft, no row
  // prints Open. The URL row carries its source and its live-read head kept
  // it current, so no unreachable chip.
  await expect(rows.nth(5).getByText("Draft", { exact: true })).toBeVisible();
  await expect(page.getByText("Open", { exact: true })).toHaveCount(0);
  await expect(
    rows.nth(0).getByRole("link", { name: /Added from a URL\./ }),
  ).toBeAttached();
  await expect(page.getByText("Unreachable")).toHaveCount(0);

  // Inline code in a title renders as code.
  await expect(rows.nth(2).locator("code")).toHaveText("ledger");

  expect(faults).toEqual([]);

  // GitHub has commits the behind row's brief does not cover: the warning
  // chip, and Regenerate leading its menu.
  const behindRow = rows.nth(4);
  await expect(behindRow.getByText("New commits")).toBeVisible();
  // The actions answer only once the first-load fade has settled.
  await waitForFirstLoad(page);
  await behindRow.hover();
  const more = behindRow.getByRole("button", { name: "More actions" });
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("menuitem", { name: "Regenerate" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByTestId("inbox-row").first().getByText("New commits"),
  ).toHaveCount(0);

  await test.step("the Generate button waits for a pasted URL", async () => {
    const generate = page.getByRole("button", { name: "Generate brief" });
    await expect(generate).toBeHidden();

    const urlBox = page.getByLabel("Pull request URL");
    const trigger = page.getByRole("button", { name: "New brief" });
    await expect(urlBox).toHaveCount(0);
    await page.keyboard.press("u");
    await expect(urlBox).toBeFocused();
    await urlBox.fill("https://github.com/acme/payments/pull/101");
    await expect(generate).toBeVisible();
    await urlBox.fill("");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });

  await test.step("the View control unfolds the list into one", async () => {
    await expect(page.getByText("Not waiting on you")).toBeVisible();

    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("option", { name: "Mixed" }).click();

    await expect(page).toHaveURL(/layout=mixed/);
    await expect(page.getByText("Not waiting on you")).toBeHidden();
    await expect(
      page.getByRole("button", { name: "View Mixed" }),
    ).toBeVisible();
  });
});

test("the controls never scroll the page sideways at 320px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/?review=new&layout=mixed&direction=asc");
  await waitForFirstLoad(page);
  const filters = page.getByRole("button", { name: /^Filters/ });
  await expect(filters).toBeVisible();
  const view = page.getByRole("button", { name: "View Mixed" });
  const sort = page.getByRole("button", { name: "Sort Updated, oldest first" });
  await expect(view).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const filterBox = await readBox(filters);
  expect((await readBox(view)).y).toBeCloseTo(filterBox.y, 0);
  expect((await readBox(sort)).y).toBeCloseTo(filterBox.y, 0);

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  await filters.click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await expect(
    sheet.getByRole("button", { name: "Clear filters" }),
  ).toBeVisible();
});

test("mobile search leaves a single action row under the heading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await waitForFirstLoad(page);
  await page.evaluate(() => document.fonts.ready);
  const title = await readBox(
    page.getByRole("heading", { name: "Briefs", exact: true }),
  );
  const create = await readBox(page.getByRole("button", { name: "New brief" }));
  expect(Math.abs(getMiddle(title) - getMiddle(create))).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  const filters = page.getByRole("button", { name: /^Filters/ });
  const sort = page.getByRole("button", { name: "Sort Updated" });
  const view = page.getByRole("button", { name: "View", exact: true });
  await page.getByRole("button", { name: /^Updated [0-9]/ }).click();
  await expect(filters).toHaveAccessibleName(/1 changed/);
  const filterBox = await readBox(filters);
  expect((await readBox(sort)).y).toBeCloseTo(filterBox.y, 0);
  expect((await readBox(view)).y).toBeCloseTo(filterBox.y, 0);
  await page.setViewportSize({ width: 320, height: 800 });
  const counts = page
    .getByRole("group", { name: "Review", exact: true })
    .getByRole("button");
  const [first, second, third, fourth] = await Promise.all([
    readBox(counts.nth(0)),
    readBox(counts.nth(1)),
    readBox(counts.nth(2)),
    readBox(counts.nth(3)),
  ]);
  expect(first.y).toBe(second.y);
  expect(third.y).toBe(fourth.y);
  expect(third.y).toBeGreaterThan(first.y);
  await filters.click();
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(filters).toHaveAccessibleName("Filters");
  await page.keyboard.press("Escape");
});

test("the keyboard cursor carries focus, so Tab goes on from its row", async ({
  page,
}) => {
  await page.goto("/");
  await waitForFirstLoad(page);
  const cursorRow = page.locator('li[data-cursor="true"]');
  await page.keyboard.press("j");
  await expect(cursorRow).toBeVisible();

  const rowLink = readBriefLink(cursorRow);
  await expect(rowLink).toBeFocused();
  const cursorRowHref = (await rowLink.getAttribute("href")) ?? "";
  expect(cursorRowHref).not.toBe("");

  // The cursor follows focus, so the focused row is found by its brief link.
  await page.keyboard.press("Tab");
  const focusedRow = page.locator("li").filter({ has: page.locator(":focus") });
  const focusedRowLink = readBriefLink(focusedRow);
  await expect(focusedRowLink).toHaveAttribute("href", cursorRowHref);
  await expect(focusedRowLink).not.toBeFocused();

  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/repos\/\d+\/pulls\/\d+/);

  await expect(page.getByTestId("brief-summary")).toBeVisible();
  await page.goBack();
  await expect(rowLink).toHaveAttribute("href", cursorRowHref);
  await expect(rowLink).toBeFocused();
});

const GITHUB_LINK_NAME = "Open on GitHub";

/** A row's link to its brief; the row's other link opens the pull on GitHub. */
function readBriefLink(row: Locator): Locator {
  return row.getByRole("link").filter({ hasNotText: GITHUB_LINK_NAME });
}
