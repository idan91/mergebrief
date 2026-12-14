// The Split card fills the masthead beside the summary: it starts on the
// masthead's top edge, ends on the fold stack's bottom edge, and keeps its
// height while a fold is open.
import { expect, test, type Page } from "@playwright/test";

import { HELD_ATTRIBUTE } from "../../src/features/brief/ui/components/BriefView/Masthead/consts";
import { FIXTURE_ROUTE_REV1, FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import {
  EDGE_TOLERANCE_PX,
  getBottom,
  getRight,
  readBox,
} from "../support/geometry";
import { gotoSettledBrief } from "../support/page";

const DESKTOP_WIDTHS = [1280, 1350, 1600] as const;
const VIEWPORT_HEIGHT = 950;
/** The last section reaches the card border. */
const LAST_ROW_TO_CARD_BOTTOM_PX = 1;

function getMasthead(page: Page) {
  const masthead = page.getByTestId("masthead");
  return {
    masthead,
    card: page.getByTestId("stats-card"),
    stack: masthead.locator(":scope > :last-child"),
    rows: page.getByTestId("stats-card").locator("section").last(),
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

test("each disclosure opens and closes under the same pointer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const headings = page
    .getByTestId("masthead-folds")
    .getByRole("heading", { level: 2 });
  for (const name of [
    /Product diff/,
    /Intent check/,
    /Conversation/,
    /Original description/,
  ]) {
    const toggle = headings.getByRole("button", { name });
    await toggle.scrollIntoViewIfNeeded();
    const box = await readBox(toggle);
    const click = () =>
      page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expectCardAligned(page);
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

test("the reading toolbar blends into the page at rest and pins on scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const toolbar = page.getByTestId("reading-toolbar");

  await expect(toolbar).not.toHaveAttribute("data-stuck", /.*/);
  for (const side of ["top", "right", "bottom", "left"]) {
    await expect(toolbar).toHaveCSS(`border-${side}-color`, "rgba(0, 0, 0, 0)");
  }
  await expect(toolbar).toHaveCSS("border-top-left-radius", "0px");
  await expect(toolbar).toHaveCSS("border-top-right-radius", "0px");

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

test("the comparison tip fits the viewport and closes on Escape", async ({
  page,
}) => {
  const width = 1024;
  await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV1);
  const option = page.getByRole("radio", { disabled: true }).first();
  await option.focus();
  const id = await option.getAttribute("aria-describedby");
  const tip = page.locator(`[id="${id}"]`);
  await expect(tip).toBeVisible();
  await expect(async () => {
    const box = await readBox(tip);
    expect(box.x).toBeGreaterThan(0);
    expect(getRight(box)).toBeLessThan(width);
    expect(box.y).toBeGreaterThan(0);
    expect(getBottom(box)).toBeLessThan(VIEWPORT_HEIGHT);
  }).toPass();
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
});

test("the toolbar moves without overshoot in both sidebar directions", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 2560, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  for (const name of ["Expand sidebar", "Collapse sidebar"]) {
    const toggle = page.getByRole("button", { name });
    const samples = await toggle.evaluate(async (button) => {
      const overview = document.querySelector('[data-testid="masthead"]')!;
      const control = document.querySelector(
        '[data-testid="reading-toolbar"] > :first-child',
      )!;
      const positions: number[][] = [];
      for (let frame = 0; frame < 30; frame++) {
        positions.push([
          overview.getBoundingClientRect().left,
          control.getBoundingClientRect().left,
        ]);
        if (frame === 0 && button instanceof HTMLButtonElement) {
          button.click();
        }
        await new Promise(requestAnimationFrame);
      }
      return positions;
    });
    const sign = name === "Expand sidebar" ? -1 : 1;
    expect(samples.every(([left]) => left === samples[0]![0])).toBe(true);
    const points = samples.map((sample) => sign * sample[1]!);
    expect(Math.min(...points)).toBeGreaterThanOrEqual(
      points[0]! - EDGE_TOLERANCE_PX,
    );
    expect(points.at(-1)!).toBeGreaterThan(points[0]!);
  }
});

for (const width of [390, 1350]) {
  test(`the Intent legend fits a short viewport at ${String(width)}px`, async ({
    page,
  }) => {
    const height = 550;
    await page.setViewportSize({ width, height });
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const folds = page.getByTestId("masthead-folds");
    await folds.getByRole("button", { name: /Intent check/ }).click();
    const trigger = folds.getByRole("button", { name: "What these mean" });
    await trigger.click();
    const legend = page.locator('[aria-label="What each bucket means"]');
    await expect(legend).toBeVisible();
    if (width === 390) {
      await expect(legend).toHaveAttribute("data-sheet", "");
    } else {
      await expect(legend).not.toHaveAttribute("data-sheet", "");
      await expect
        .poll(() =>
          legend.evaluate((el) =>
            parseFloat(el.style.getPropertyValue("--popover-available-height")),
          ),
        )
        .toBeGreaterThan(0);
    }
    await expect(async () => {
      const box = await readBox(legend);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(getBottom(box)).toBeLessThanOrEqual(height + EDGE_TOLERANCE_PX);
    }).toPass();
    await legend.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const last = legend.locator("section > :last-child");
    await expect(last).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(legend).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}
