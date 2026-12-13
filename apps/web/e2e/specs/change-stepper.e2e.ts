// The revision change stepper walks the comparison's rails in document
// order: each step lands on the next rail, and a step back returns to the one
// before, wherever in the reading band the last landing left its rail.
import { expect, type Page, test } from "@playwright/test";

import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief, waitForSettledDiffs } from "../support/page";

const COMPARED_FULL = `${FIXTURE_ROUTE_REV2}&view=full&compare=previous-brief`;
const SETTLE_SAMPLE_MS = 150;

async function readVisibleRailKeys(page: Page): Promise<string[]> {
  return page
    .locator("main [data-jump-target]")
    .evaluateAll((rails) =>
      rails
        .filter((rail) => rail.closest("[hidden]") === null)
        .map((rail) => rail.getAttribute("data-jump-target") ?? ""),
    );
}

/**
 * The rails ride the diff rows, which are fetched after the page: resolves
 * with every rail once the first has drawn and no diff is still loading.
 */
async function readRailKeysOnceDrawn(page: Page): Promise<string[]> {
  await expect
    .poll(async () => (await readVisibleRailKeys(page)).length)
    .toBeGreaterThan(0);
  await waitForSettledDiffs(page);
  return readVisibleRailKeys(page);
}

/**
 * The document's last rail: a group far off screen mounts no cards, so the
 * rails mounted at load stop short of it. Read at the page's end, then back
 * at the top where the walk starts.
 */
async function readLastRailKey(page: Page): Promise<string | undefined> {
  await page.evaluate(() => {
    window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" });
  });
  await readRailKeysOnceDrawn(page);
  await waitForScrollToSettle(page);
  const last = (await readVisibleRailKeys(page)).at(-1);
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await waitForScrollToSettle(page);
  return last;
}

async function readFocusedRailKey(page: Page): Promise<string | null> {
  return page.evaluate(
    () => document.activeElement?.getAttribute("data-jump-target") ?? null,
  );
}

async function waitForScrollToSettle(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        (sampleMs) =>
          new Promise<boolean>((resolve) => {
            const before = window.scrollY;
            window.setTimeout(
              () => resolve(window.scrollY === before),
              sampleMs,
            );
          }),
        SETTLE_SAMPLE_MS,
      ),
    )
    .toBe(true);
}

async function stepTo(
  page: Page,
  buttonName: string,
  expectedKey: string | undefined,
): Promise<void> {
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  await expect.poll(() => readFocusedRailKey(page)).toBe(expectedKey);
  await waitForScrollToSettle(page);
}

test("the change stepper steps through rails in order and back", async ({
  page,
}) => {
  await gotoSettledBrief(page, `${COMPARED_FULL}&diff=split`);
  const keys = await readRailKeysOnceDrawn(page);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys.length).toBeGreaterThanOrEqual(3);

  await stepTo(page, "Next change", keys[0]);
  await stepTo(page, "Next change", keys[1]);
  await stepTo(page, "Next change", keys[2]);
  await stepTo(page, "Previous change", keys[1]);
});

test("the change stepper wraps from the last change back to the first", async ({
  page,
}) => {
  await gotoSettledBrief(page, COMPARED_FULL);
  const keys = await readRailKeysOnceDrawn(page);
  const lastKey = await readLastRailKey(page);
  const announcement = page.getByTestId("brief-live");

  await stepTo(page, "Previous change", lastKey);
  await expect(announcement).toHaveText("Wrapped around to the last change.");
  await stepTo(page, "Next change", keys[0]);
  await expect(announcement).toHaveText("Wrapped around to the first change.");
});

for (const view of ["unified", "split"]) {
  test(`selecting a line beside a ${view} revision rail keeps the line link`, async ({
    page,
  }) => {
    await gotoSettledBrief(page, `${COMPARED_FULL}&diff=${view}`);
    await waitForSettledDiffs(page);
    const row = page.locator('#c4 tr:has([data-line-new="542"])').first();
    const number = row.locator("[data-gutter] + [data-select-anchor]").last();
    await number.evaluate((cell) =>
      cell.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    // A continuation row, just inside the number beside the outer rail or seam.
    await number.click({ position: { x: 3, y: 10 } });
    await expect(page).toHaveURL(/[?&]l=c4\.R542(?:&|$)/);
  });
}
