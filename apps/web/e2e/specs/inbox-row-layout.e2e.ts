// The Inbox is one surface: the fold line sits between its rows with no gap.
// On a phone a row keeps its actions beside its title, with its facts on the
// line under both; on a desktop they stay beside the title and the facts.
import { expect, test, type Page } from "@playwright/test";

import {
  EDGE_TOLERANCE_PX,
  getBottom,
  getMiddle,
  getRight,
  readBox,
  type Box,
} from "../support/geometry";
import { waitForFirstLoad } from "../support/page";

const PHONE = { width: 390, height: 844 };
const SMALL_PHONE = { width: 350, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
/** Two 20px title lines. */
const TITLE_BUDGET_PX = 40;
const MIN_TARGET_PX = 24;
/** How far the tick box's 44px tap area reaches from the box's middle. */
const TICK_REACH_PX = 22;
/** A step to either side of where that area ends. */
const EDGE_STEP_PX = 2;

async function gotoInbox(page: Page): Promise<void> {
  await page.goto("/");
  await waitForFirstLoad(page);
}

async function readRowBoxes(page: Page): Promise<Box[]> {
  const rows = await page.getByTestId("inbox-row").all();
  return Promise.all(rows.map((row) => readBox(row)));
}

test("the fold line sits between the rows of one surface", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await gotoInbox(page);
  const fold = page.locator("#inbox-fold");
  const foldBox = await readBox(fold);
  const surfaceBox = await readBox(fold.locator(".."));
  const rowBoxes = await readRowBoxes(page);

  const above = rowBoxes.filter((box) => box.y < foldBox.y);
  const below = rowBoxes.filter((box) => box.y > foldBox.y);
  expect(above.length).toBeGreaterThan(0);
  expect(below.length).toBeGreaterThan(0);
  const lastAbove = Math.max(...above.map(getBottom));
  const firstBelow = Math.min(...below.map((box) => box.y));
  expect(Math.abs(lastAbove - foldBox.y)).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  expect(Math.abs(firstBelow - getBottom(foldBox))).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  for (const box of [foldBox, ...rowBoxes]) {
    expect(box.x).toBeGreaterThanOrEqual(surfaceBox.x);
    expect(getRight(box)).toBeLessThanOrEqual(getRight(surfaceBox));
    expect(getBottom(box)).toBeLessThanOrEqual(getBottom(surfaceBox));
  }
});

test("a phone row keeps its actions beside its title", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await gotoInbox(page);

  for (const row of await page.getByTestId("inbox-row").all()) {
    const titleBox = await readBox(row.getByTestId("inbox-row-title"));
    const actionBox = await readBox(row.getByRole("button").last());
    const titleMiddle = getMiddle(titleBox);

    expect(titleBox.height).toBeLessThanOrEqual(TITLE_BUDGET_PX);
    expect(titleMiddle).toBeGreaterThan(actionBox.y);
    expect(titleMiddle).toBeLessThan(getBottom(actionBox));
    expect(actionBox.x).toBeGreaterThanOrEqual(getRight(titleBox));
    expect(actionBox.width).toBeGreaterThanOrEqual(MIN_TARGET_PX);
    expect(actionBox.height).toBeGreaterThanOrEqual(MIN_TARGET_PX);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a desktop row keeps its actions beside its title", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await gotoInbox(page);

  for (const row of await page.getByTestId("inbox-row").all()) {
    const linkBox = await readBox(row.locator("[data-row-link]"));
    const actionBox = await readBox(row.getByRole("button").last());
    const middle = getMiddle(actionBox);

    expect(middle).toBeGreaterThan(linkBox.y);
    expect(middle).toBeLessThan(getBottom(linkBox));
    expect(actionBox.x).toBeGreaterThanOrEqual(getRight(linkBox));
  }
});

const COUNT_SCOPE = "Counts exclude drafts, closed and archived PRs.";
const COUNT_HELP = "Which pull requests count?";

test("review counts stay centered while their explanation opens", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await gotoInbox(page);
  const counts = page.getByRole("group", { name: "Review", exact: true });
  const heading = page.getByRole("heading", { level: 1 });
  const info = page.getByRole("button", { name: COUNT_HELP });
  const tip = page.getByRole("tooltip");
  await expect(counts).toHaveAccessibleDescription(COUNT_SCOPE);
  await expect(info).toHaveAccessibleDescription(COUNT_SCOPE);
  await expect(counts.getByRole("button")).toHaveCount(4);
  await expect(tip).toBeHidden();
  const before = await readBox(counts);
  expect(
    Math.abs(getMiddle(await readBox(heading)) - getMiddle(before)),
  ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await info.hover();
  await expect(tip).toHaveText(COUNT_SCOPE);
  expect(await readBox(counts)).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await counts.getByRole("button").last().press("Tab");
  await expect(info).toBeFocused();
  await expect(tip).toHaveText(COUNT_SCOPE);
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(info).toBeFocused();
  await expect(page).toHaveURL(/\/$/);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: PHONE });

  test("a tap explains the counts without filtering the Inbox", async ({
    page,
  }) => {
    await gotoInbox(page);
    const info = page.getByRole("button", { name: COUNT_HELP });
    const tip = page.getByRole("tooltip");
    await info.tap();
    await expect(tip).toHaveText(COUNT_SCOPE);
    await expect(tip).toBeInViewport({ ratio: 1 });
    await info.tap();
    await expect(tip).toBeHidden();
    await info.tap();
    await expect(tip).toBeVisible();
    await page.getByRole("heading", { level: 1 }).tap();
    await expect(tip).toBeHidden();
    await expect(page).toHaveURL(/\/$/);
  });

  test("a tap names a review mark without opening or selecting the row", async ({
    page,
  }) => {
    await gotoInbox(page);
    const row = page.getByTestId("inbox-row").first();
    const mark = row.getByRole("button", { name: "New", exact: true });
    await mark.tap();
    const tip = page.getByRole("tooltip");
    await expect(tip).toHaveText("New");
    await expect(row.getByRole("checkbox")).not.toBeChecked();
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("heading", { name: "Briefs", exact: true }).tap();
    await expect(tip).toBeHidden();
  });

  test("a tap at the edge of the tick box's area goes to one control", async ({
    page,
  }) => {
    await gotoInbox(page);
    const row = page.getByTestId("inbox-row").first();
    const checkbox = row.getByRole("checkbox");
    const label = row
      .locator("label")
      .filter({ has: page.getByRole("checkbox") });
    await label.scrollIntoViewIfNeeded();
    const tick = await readBox(label);
    const edge = tick.x + tick.width / 2 + TICK_REACH_PX;
    const middle = getMiddle(tick);
    const tip = page.getByRole("tooltip");

    await page.touchscreen.tap(edge - EDGE_STEP_PX, middle);
    await expect(checkbox).toBeChecked();
    await expect(tip).toBeHidden();

    await page.touchscreen.tap(edge + EDGE_STEP_PX, middle);
    await expect(tip).toHaveText("New");
    await expect(checkbox).toBeChecked();
  });
});

for (const viewport of [PHONE, DESKTOP]) {
  test(`selection leaves the first row in place at ${String(viewport.width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await gotoInbox(page);
    const first = page.getByTestId("inbox-row").first();
    const box = first.getByRole("checkbox");
    const before = await readBox(first);
    await box.press("Space");
    await expect(box).toBeChecked();
    expect(await readBox(first)).toEqual(before);
    await box.press("Space");
    await expect(box).not.toBeChecked();
    expect(await readBox(first)).toEqual(before);
  });
}

test("the eligibility message leaves narrow rows in place", async ({
  page,
}) => {
  await page.setViewportSize(SMALL_PHONE);
  await gotoInbox(page);
  const rows = page.getByTestId("inbox-row");
  const reviewed = rows.filter({
    has: page.getByRole("button", { name: "Reviewed", exact: true }),
  });
  const checkbox = reviewed.getByRole("checkbox");
  const first = rows.first();
  function readFirstTop(): Promise<number> {
    return first.evaluate(
      (row) => row.getBoundingClientRect().top + window.scrollY,
    );
  }

  const before = await readFirstTop();
  await checkbox.press("Space");
  await expect(page.getByText("1 cannot be deleted")).toBeVisible();
  expect(await readFirstTop()).toBe(before);
  await checkbox.press("Space");
  expect(await readFirstTop()).toBe(before);
});
