// The Split card fills the masthead beside the summary: it starts on the
// masthead's top edge, ends on the fold stack's bottom edge, and keeps its
// height while a fold is open. Each share draws its bar under its own label.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { HELD_ATTRIBUTE } from "../../src/features/brief/ui/components/BriefView/Masthead/consts";
import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";

const DESKTOP_WIDTHS = [1280, 1350, 1600] as const;
const VIEWPORT_HEIGHT = 950;
/** Layout rounds a sub-pixel edge either way. */
const EDGE_TOLERANCE_PX = 1;
/** The card's bottom padding plus its 1px edge. */
const LAST_ROW_TO_CARD_BOTTOM_PX = 25;
const BAR_HEIGHT_PX = 6;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function readBox(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error("the element has no box");
  }
  return box;
}

function getBottom(box: Box): number {
  return box.y + box.height;
}

function getMasthead(page: Page) {
  const masthead = page.getByTestId("masthead");
  return {
    masthead,
    card: page.getByTestId("stats-card"),
    stack: masthead.locator(":scope > :last-child"),
    rows: page.getByTestId("split-rows").locator("li"),
  };
}

async function expectCardAligned(page: Page): Promise<void> {
  const { masthead, card, stack } = getMasthead(page);
  await expect(async () => {
    const cardBox = await readBox(card);
    const gridBox = await readBox(masthead);
    const stackBox = await readBox(stack);
    const topGap = Math.abs(cardBox.y - gridBox.y);
    const bottomGap = Math.abs(getBottom(cardBox) - getBottom(stackBox));
    expect(topGap).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    expect(bottomGap).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  }).toPass();
}

for (const width of DESKTOP_WIDTHS) {
  test(`the card spans the masthead with its bottom inset at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const { card, rows } = getMasthead(page);

    await expectCardAligned(page);

    const cardBox = await readBox(card);
    const lastRowBox = await readBox(rows.last());
    const inset = getBottom(cardBox) - getBottom(lastRowBox);
    expect(Math.abs(inset - LAST_ROW_TO_CARD_BOTTOM_PX)).toBeLessThanOrEqual(
      EDGE_TOLERANCE_PX,
    );
  });
}

test("each share draws a row-wide bar under its name and percentage", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const { rows } = getMasthead(page);
  await expect(rows.first()).toBeVisible();

  for (const row of await rows.all()) {
    const rowBox = await readBox(row);
    const percentBox = await readBox(row.getByText(/^\d+%$/));
    const barBox = await readBox(row.locator(':scope > [aria-hidden="true"]'));

    expect(barBox.y).toBeGreaterThanOrEqual(getBottom(percentBox));
    expect(Math.abs(barBox.width - rowBox.width)).toBeLessThanOrEqual(
      EDGE_TOLERANCE_PX,
    );
    expect(barBox.height).toBe(BAR_HEIGHT_PX);
    const percentRightGap = Math.abs(
      percentBox.x + percentBox.width - (rowBox.x + rowBox.width),
    );
    expect(percentRightGap).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  }
});

test("an open fold holds the card's height and closing it realigns", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const { masthead, card } = getMasthead(page);
  await expectCardAligned(page);
  const restingHeight = (await readBox(card)).height;
  const fold = page.locator("#conversation-heading");

  await fold.click();
  await expect(masthead).toHaveAttribute(HELD_ATTRIBUTE, /.*/);
  await expect
    .poll(async () => Math.abs((await readBox(card)).height - restingHeight))
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);

  await fold.click();
  await expect(masthead).not.toHaveAttribute(HELD_ATTRIBUTE, /.*/);
  await expectCardAligned(page);
});

test("the reading toolbar keeps its whole edge at rest and pins on scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const toolbar = page.getByTestId("reading-toolbar");

  await expect(toolbar).not.toHaveAttribute("data-stuck", /.*/);
  for (const side of ["top", "right", "bottom", "left"]) {
    await expect(toolbar).toHaveCSS(`border-${side}-width`, "1px");
  }
  await expect(toolbar).toHaveCSS("border-top-left-radius", "12px");
  await expect(toolbar).toHaveCSS("border-top-right-radius", "12px");

  const restingTop = (await readBox(toolbar)).y;
  await page.evaluate((top) => {
    window.scrollTo({ top, behavior: "instant" });
  }, restingTop + VIEWPORT_HEIGHT);
  await expect(toolbar).toHaveAttribute("data-stuck", /.*/);

  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await expect(toolbar).not.toHaveAttribute("data-stuck", /.*/);
});
