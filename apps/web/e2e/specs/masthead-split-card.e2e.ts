import { expect, test, type Page } from "@playwright/test";
import type { Provider } from "types/generator-config";
import type { StoredBrief } from "brief-core/artifact";

import {
  MEDIA_CONCERNS,
  MEDIA_DESCRIPTION,
  MEDIA_SOURCE,
  MEDIA_SUMMARY,
} from "../fixtures/inbox";

import {
  FIXTURE_PR_PATH,
  FIXTURE_ROUTE_REV1,
  FIXTURE_ROUTE_REV2,
} from "../fixtures/ids";
import {
  EDGE_TOLERANCE_PX,
  getBottom,
  getRight,
  readBox,
} from "../support/geometry";
import { gotoSettledBrief, waitForFirstLoad } from "../support/page";

import { SIDEBAR_SLIDE_IN_MS } from "../../src/features/brief/ui/components/BriefView/Sidebar/consts";
const MOTION_VIEWPORT = 2560;
const MOTION_SAMPLE_MS = SIDEBAR_SLIDE_IN_MS * 2;
const LAPTOP_WIDTHS = [1280, 1350] as const;
const DESKTOP_WIDTHS = [...LAPTOP_WIDTHS, 1600, 3440] as const;
const MASTHEAD_MAX_WIDTH = 2048;
const MIN_CHANGELOG_GAP = 12;
const WIDE_VIEWPORT = 3440;
const PHONE_VIEWPORT = 390;
const SIDEBAR_VIEWPORT = 1660;
const VIEWPORT_HEIGHT = 950;
/** The last section reaches the card border. */
const LAST_ROW_TO_CARD_BOTTOM_PX = 1;
const MIN_IMAGE_TARGET_PX = 24;

function getMasthead(page: Page) {
  const masthead = page.getByTestId("masthead");
  return {
    masthead,
    card: page.getByTestId("stats-card"),
    stack: masthead.getByTestId("masthead-folds").locator(".."),
    rows: page.getByTestId("stats-card").locator("section").last(),
  };
}

async function expectCardAligned(page: Page, beside = true): Promise<void> {
  const { masthead, card, stack } = getMasthead(page);
  await expect(async () => {
    const cardBox = await readBox(card);
    const gridBox = await readBox(masthead);
    const stackBox = await readBox(stack);
    expect(cardBox.y).toBeGreaterThanOrEqual(gridBox.y);
    if (beside) {
      expect(getRight(stackBox)).toBeLessThan(cardBox.x);
      expect(Math.abs(cardBox.y - gridBox.y)).toBeLessThanOrEqual(
        EDGE_TOLERANCE_PX,
      );
      return;
    }
    expect(getBottom(cardBox)).toBeLessThanOrEqual(stackBox.y);
    expect(Math.abs(stackBox.width - gridBox.width)).toBeLessThanOrEqual(
      EDGE_TOLERANCE_PX,
    );
  }).toPass();
}

for (const width of LAPTOP_WIDTHS) {
  test(`the card sits beside the overview at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const { card, rows, stack } = getMasthead(page);

    await expectCardAligned(page);

    const cardBox = await readBox(card);
    const stackBox = await readBox(stack);
    expect(getRight(stackBox)).toBeLessThan(cardBox.x);
    expect(
      Math.abs(getBottom(cardBox) - getBottom(stackBox)),
    ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    const lastRowBox = await readBox(rows.last());
    const inset = getBottom(cardBox) - getBottom(lastRowBox);
    expect(Math.abs(inset - LAST_ROW_TO_CARD_BOTTOM_PX)).toBeLessThanOrEqual(
      EDGE_TOLERANCE_PX,
    );
  });
}

test("full review progress stops at the sidebar edge", async ({ page }) => {
  await page.setViewportSize({
    width: SIDEBAR_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const selector = 'header [style*="--progress-scale"]';
  const progress = page.locator(selector);
  const sidebar = page.getByTestId("sidebar");
  await page.addStyleTag({
    content: `${selector} { --progress-scale: 1 !important; }`,
  });
  await expect
    .poll(() =>
      progress.evaluate((track) => {
        const fill = getComputedStyle(track, "::before");
        return new DOMMatrixReadOnly(fill.transform).a;
      }),
    )
    .toBe(1);

  async function expectAligned(): Promise<void> {
    await expect(async () => {
      const bar = await readBox(progress);
      const panel = await readBox(sidebar);
      expect(Math.abs(getRight(bar) - panel.x)).toBeLessThanOrEqual(
        EDGE_TOLERANCE_PX,
      );
    }).toPass();
  }

  await expectAligned();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expect(page.getByRole("tab", { name: "This PR" })).toBeVisible();
  await expect(page.getByText(/file list is incomplete/)).toHaveCount(0);
  await expectAligned();
  await page.setViewportSize({
    width: LAPTOP_WIDTHS[0],
    height: VIEWPORT_HEIGHT,
  });
  await expectAligned();
});

test("the overview and toolbar move together in both sidebar directions", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({
    width: MOTION_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  for (const name of ["Expand sidebar", "Collapse sidebar"]) {
    const toggle = page.getByRole("button", { name });
    const samples = await toggle.evaluate(async (button, duration) => {
      const overview = document.querySelector('[data-testid="masthead"]')!;
      const control = document.querySelector(
        '[data-testid="reading-toolbar"] > :first-child',
      )!;
      const positions: number[][] = [];
      const start = performance.now();
      do {
        positions.push([
          overview.getBoundingClientRect().left,
          control.getBoundingClientRect().left,
        ]);
        if (positions.length === 1 && button instanceof HTMLButtonElement) {
          button.click();
        }
        await new Promise(requestAnimationFrame);
      } while (performance.now() - start < duration);
      return positions;
    }, MOTION_SAMPLE_MS);
    const initialGap = samples[0]![1]! - samples[0]![0]!;
    for (const [overview, toolbar] of samples) {
      const gap = toolbar! - overview!;
      expect(Math.abs(gap - initialGap)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    }
    const sign = name === "Expand sidebar" ? -1 : 1;
    for (const column of [0, 1]) {
      const points = samples.map((sample) => sign * sample[column]!);
      expect(Math.min(...points)).toBeGreaterThanOrEqual(
        points[0]! - EDGE_TOLERANCE_PX,
      );
      expect(points.at(-1)!).toBeGreaterThan(points[0]!);
    }
  }
});

test("the Overview uses its reading width on desktop and fits a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDE_VIEWPORT, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const summary = page.getByTestId("brief-summary");
  const title = summary.getByRole("heading", { name: "Overview" });
  const body = summary.getByText(/^A fixture brief for the browser suite/);
  await expect(title).toHaveCSS("font-size", "22px");
  await expect(title).toHaveCSS("letter-spacing", "-0.44px");
  await expect(body).toHaveCSS("font-size", "16px");
  await page.evaluate(() => document.fonts.ready);
  const measure = await body.evaluate((paragraph) => {
    const ruler = document.createElement("span");
    ruler.style.cssText = "position: absolute; inline-size: 90ch";
    paragraph.append(ruler);
    const width = ruler.getBoundingClientRect().width;
    ruler.remove();
    return width;
  });
  expect((await readBox(body)).width).toBeCloseTo(measure);
  await page.setViewportSize({
    width: PHONE_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  await expect(body).toHaveCSS("font-size", "16px");
  expect(getRight(await readBox(body))).toBeLessThanOrEqual(PHONE_VIEWPORT);
});

test("wide screens keep the overview beside the card and let the diff grow", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDE_VIEWPORT, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const { masthead, card, stack } = getMasthead(page);
  const gridBox = await readBox(masthead);
  const cardBox = await readBox(card);
  const stackBox = await readBox(stack);
  expect(gridBox.width).toBe(MASTHEAD_MAX_WIDTH);
  expect(getRight(stackBox)).toBeLessThan(cardBox.x);
  expect(
    Math.abs(getBottom(stackBox) - getBottom(cardBox)),
  ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  expect(Math.abs(cardBox.y - gridBox.y)).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  expect(
    (await readBox(page.getByTestId("brief-chunk").first())).width,
  ).toBeGreaterThan(gridBox.width);
  await page.locator("#conversation-heading").click();
  await expect
    .poll(async () => Math.abs((await readBox(card)).height - cardBox.height))
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);

  await page.setViewportSize({
    width: SIDEBAR_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await expectCardAligned(page);
  const tabs = page.getByRole("tablist", { name: "Sidebar tabs" });
  const current = tabs.getByRole("tab", { name: "This PR" });
  const revisions = tabs.getByRole("tab", { name: "Revisions" });
  expect(
    Math.abs((await readBox(current)).width - (await readBox(revisions)).width),
  ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await current.press("ArrowRight");
  await expect(revisions).toBeFocused();
  await expect(revisions).toHaveAttribute("aria-selected", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(revisions).toHaveCSS("transition-duration", "0s");
  // With larger text the same viewport has too little room for both columns.
  await page.addStyleTag({ content: "html { font-size: 125% !important; }" });
  await expectCardAligned(page, false);
});

test("restores the card and open disclosure after visiting Changes only", async ({
  page,
}) => {
  // Below the width cap, switching views also changes the space for the sidebar.
  await page.setViewportSize({
    width: SIDEBAR_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const { card, masthead } = getMasthead(page);
  const full = page.getByRole("radio", { name: "Full brief", exact: true });
  const changes = page.getByRole("radio", {
    name: "Changes only",
    exact: true,
  });
  const fullHeight = (await readBox(card)).height;
  await changes.press("Space");
  await expect(changes).toBeChecked();
  await expect(page.getByTestId("reading-toolbar")).toBeHidden();
  await expect(masthead).toBeHidden();
  await full.press("Space");
  await expect(full).toBeChecked();

  await masthead.getByRole("button", { name: "Show changelog" }).click();
  await changes.press("Space");
  await expect(changes).toBeChecked();
  await expect(masthead).toBeHidden();
  await full.press("Space");
  await expect(full).toBeChecked();
  await expect
    .poll(async () => Math.abs((await readBox(card)).height - fullHeight))
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await masthead.getByRole("button", { name: "Hide changelog" }).click();
  for (const name of [
    /Product diff/,
    /Intent check/,
    /Conversation/,
    /Original description/,
  ]) {
    const toggle = masthead
      .getByRole("heading", { level: 2 })
      .getByRole("button", { name });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await changes.press("Space");
    await expect(changes).toBeChecked();
    await expect(masthead).toBeHidden();
    await full.press("Space");
    await expect(full).toBeChecked();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect
      .poll(async () => Math.abs((await readBox(card)).height - fullHeight))
      .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    await toggle.click();
  }
});

test("a short overview holds the fold headers and spaces the changelog", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDE_VIEWPORT, height: VIEWPORT_HEIGHT });
  await page.goto("/");
  await waitForFirstLoad(page);
  await page.route(`**/api${FIXTURE_PR_PATH}/brief?*`, async (route) => {
    const response = await route.fetch();
    const brief: StoredBrief = await response.json();
    const summary =
      "Rename one property.\n\n## Changelog\n\n- Renamed the property";
    await route.fulfill({ response, json: { ...brief, summary } });
  });
  await page.locator(`a[href*="${FIXTURE_PR_PATH}"]`).first().click();
  const { masthead, card } = getMasthead(page);
  const intent = masthead.getByRole("button", { name: /Intent check/ });
  await expect(masthead.getByRole("heading", { name: "Overview" })).toHaveCSS(
    "font-size",
    "22px",
  );
  await expect(masthead.getByText("Rename one property.")).toHaveCSS(
    "font-size",
    "16px",
  );
  await expect(intent).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const closed = await readBox(intent);
  const label = await intent.innerText();
  const stats = await readBox(card);
  await intent.click();
  await expect(intent).toHaveAttribute("aria-expanded", "true");
  await expect(intent).toHaveText(label, { useInnerText: true });
  expect(Math.abs((await readBox(intent)).y - closed.y)).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  await intent.click();
  await masthead.getByRole("button", { name: "Show changelog" }).click();
  await expect(masthead.getByText("Renamed the property")).toHaveCSS(
    "font-size",
    "15px",
  );
  const toggle = await readBox(
    masthead.getByRole("button", { name: "Hide changelog" }),
  );
  const heading = await readBox(
    masthead.getByRole("heading", { name: "Changelog" }),
  );
  expect(heading.y - getBottom(toggle)).toBeGreaterThanOrEqual(
    MIN_CHANGELOG_GAP,
  );
  expect(
    Math.abs((await readBox(card)).height - stats.height),
  ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
});

test("hides the gallery in Changes only and restores it in Full brief", async ({
  page,
}) => {
  await checkSplitList(page, MEDIA_SUMMARY);
  const strip = page.getByTestId("media-strip");
  const { masthead } = getMasthead(page);
  const changes = page.getByRole("radio", {
    name: "Changes only",
    exact: true,
  });
  await changes.press("Space");
  await expect(changes).toBeChecked();
  await expect(page.getByTestId("reading-toolbar")).toBeHidden();
  await expect(strip).toBeHidden();
  await expect(masthead).toBeHidden();
  await page
    .getByRole("radio", { name: "Full brief", exact: true })
    .press("Space");
  await expect(strip).toHaveCSS("border-bottom-width", "1px");
  await expect(masthead).toHaveCSS("margin-bottom", "0px");
});

test("the gallery spans both columns without stretching the Split", async ({
  page,
}) => {
  await checkSplitList(page, MEDIA_SUMMARY);
  await page.setViewportSize({
    width: PHONE_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  const strip = page.getByTestId("media-strip");
  await expect(strip).toHaveCSS("border-bottom-width", "0px");
  const { stack } = getMasthead(page);
  const folds = await readBox(stack);
  const gallery = await readBox(strip);
  expect(gallery.y).toBeGreaterThan(getBottom(folds));
  expect(getRight(gallery)).toBeLessThanOrEqual(PHONE_VIEWPORT);
});

test("the split list fits on first paint with a three-line summary", async ({
  page,
}) => {
  // Hard breaks reproduce the shorter layout even when the fallback font changes.
  await checkSplitList(
    page,
    "Review the changes.  \nCompare both screenshots.  \nCheck the evidence.",
  );
});

async function checkSplitList(page: Page, summary: string): Promise<void> {
  await page.setViewportSize({ width: WIDE_VIEWPORT, height: VIEWPORT_HEIGHT });
  await page.goto("/");
  await waitForFirstLoad(page);
  await page.route(`${MEDIA_SOURCE}/*.png`, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"></svg>',
    }),
  );
  await page.route(`**/api${FIXTURE_PR_PATH}/brief?*`, async (route) => {
    const response = await route.fetch();
    const brief: StoredBrief = await response.json();
    const pr = { ...brief.pr, description: MEDIA_DESCRIPTION };
    await route.fulfill({
      response,
      json: {
        ...brief,
        pr,
        summary,
        concernView: MEDIA_CONCERNS,
      },
    });
  });
  await page.locator(`a[href*="${FIXTURE_PR_PATH}"]`).first().click();
  const { card, stack, masthead } = getMasthead(page);
  const strip = page.getByTestId("media-strip");
  const legend = card.getByRole("list", { name: "Attention split by concern" });
  await expect(strip).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(legend).toHaveCSS("flex-direction", "row");
  await expect(legend).toHaveCSS("flex-wrap", "wrap");
  await expect(strip).toHaveCSS("border-bottom-width", "1px");
  const stats = await readBox(card);
  const folds = await readBox(stack);
  const gallery = await readBox(strip);
  const grid = await readBox(masthead);
  const alignment = getBottom(stats) - getBottom(folds);
  expect(Math.abs(alignment)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  expect(gallery.y).toBeGreaterThan(getBottom(stats));
  expect(Math.abs(gallery.width - grid.width)).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  expect(Math.abs(gallery.x - grid.x)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  const toolbar = page.getByTestId("reading-toolbar");
  const toolbarBox = await readBox(toolbar);
  const dividerGap = toolbarBox.y - getBottom(gallery);
  expect(Math.abs(dividerGap)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  const tile = strip.getByRole("button").first();
  await tile.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tile).toBeFocused();

  await strip.evaluate((element) => element.setAttribute("hidden", ""));
  expect((await readBox(card)).height).toBe(stats.height);
  await strip.evaluate((element) => element.removeAttribute("hidden"));
  await stack
    .getByRole("button", { name: /Intent check/ })
    .first()
    .click();
  await expect(legend).toHaveCSS("flex-direction", "row");
  await expect
    .poll(async () => (await readBox(card)).height)
    .toBe(stats.height);
}

async function openWithGeneration(
  page: Page,
  provider: Provider,
  model: string,
): Promise<void> {
  await page.goto("/");
  await waitForFirstLoad(page);
  await page.route(`**/api${FIXTURE_PR_PATH}/brief?*`, async (route) => {
    const response = await route.fetch();
    const brief: StoredBrief = await response.json();
    const generation = { provider, model, effort: "medium" };
    await route.fulfill({ response, json: { ...brief, generation } });
  });
  await page.locator(`a[href*="${FIXTURE_PR_PATH}"]`).first().click();
}

test("a narrow phone badge keeps the model readable and selectable", async ({
  page,
}) => {
  const model = "gpt-5.3-codex";
  const narrowPhone = 320;
  await page.setViewportSize({ width: narrowPhone, height: VIEWPORT_HEIGHT });
  await openWithGeneration(page, "codex", model);
  await page
    .getByRole("button", { name: "Brief controls", exact: true })
    .click();
  const sheet = page.getByTestId("brief-controls-sheet");
  const badge = sheet.locator("[data-provider-badge]");
  await expect(badge).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const selected = await badge.evaluate((element) => {
    const selection = window.getSelection();
    selection?.selectAllChildren(element);
    const text = selection?.toString();
    selection?.removeAllRanges();
    return text;
  });
  expect.soft(selected).toContain(model);
  const prefix = badge.getByText("gpt-", { exact: true });
  const readClipping = () =>
    prefix.evaluate((element) => element.scrollWidth > element.clientWidth);
  expect.soft(await readClipping()).toBe(false);
  // Exercise wider glyphs even on platforms where the default font fits.
  await badge.evaluate((element) => {
    element.style.setProperty("--font-size-1", "var(--font-size-2)");
  });
  expect.soft(await readClipping()).toBe(false);
  await expect(badge.getByText("codex", { exact: true })).toBeVisible();
  await expect(badge).toContainText("medium");
  await expect(badge).toContainText("CLI");
  const trigger = sheet.locator("[data-brief-details-trigger]");
  const bounds = await readBox(trigger);
  expect(getRight(bounds)).toBeLessThanOrEqual(narrowPhone);
});

test("a long model keeps its suffix, effort and API origin visible", async ({
  page,
}) => {
  const model =
    "anthropic/claude-opus-extended-context-with-a-long-deployment-name-20261217";
  await page.setViewportSize({
    width: LAPTOP_WIDTHS[0],
    height: VIEWPORT_HEIGHT,
  });
  await openWithGeneration(page, "anthropic", model);
  const { card, masthead } = getMasthead(page);
  const badge = card.locator("[data-provider-badge]");
  const details = card.locator("[data-brief-details-trigger]");
  await expect(badge).toContainText(model);
  await page.evaluate(() => document.fonts.ready);
  const prefix = badge.getByText(/^anthropic\//);
  expect(
    await prefix.evaluate((node) => node.scrollWidth > node.clientWidth),
  ).toBe(true);
  const badgeBox = await readBox(badge);
  for (const label of [/20261217$/, /medium$/, /^API$/]) {
    const part = badge.getByText(label);
    await expect(part).toBeVisible();
    const partBox = await readBox(part);
    expect(getRight(partBox)).toBeLessThanOrEqual(getRight(badgeBox));
  }
  const trigger = await readBox(details);
  const right = getRight(await readBox(masthead));
  const cardBox = await readBox(card);
  expect(getRight(cardBox)).toBeLessThanOrEqual(right + EDGE_TOLERANCE_PX);
  expect(getRight(trigger)).toBeLessThanOrEqual(right);
  expect(Math.abs(trigger.y - badgeBox.y)).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  await details.press("Enter");
  await expect(page.getByText(model, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.setViewportSize({
    width: PHONE_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  await page
    .getByRole("button", { name: "Brief controls", exact: true })
    .click();
  const sheet = page.getByTestId("brief-controls-sheet");
  const facts = sheet.locator("dl");
  await expect(facts).toBeVisible();
  expect(
    await facts.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  const phoneDetails = sheet.locator("[data-brief-details-trigger]");
  const phoneBox = await readBox(phoneDetails);
  expect(getRight(phoneBox)).toBeLessThanOrEqual(PHONE_VIEWPORT);
  // Wait for the sheet to finish sliding in before opening its anchored callout.
  await phoneDetails.scrollIntoViewIfNeeded();
  await phoneDetails.press("Enter");
  await expect(page.getByText(model, { exact: true })).toBeVisible();
});

test("a single image stays inside Overview without moving the stats column", async ({
  page,
}) => {
  const imageUrl = "https://github.com/acme/widgets/raw/main/overview.png";
  await page.setViewportSize({
    width: DESKTOP_WIDTHS[0],
    height: VIEWPORT_HEIGHT,
  });
  // Enter through the Inbox so the browser reads the brief after hydration.
  await page.goto("/");
  await waitForFirstLoad(page);
  await page.route(imageUrl, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="3840"></svg>',
    }),
  );
  await page.route(`**/api${FIXTURE_PR_PATH}/brief?*`, async (route) => {
    const response = await route.fetch();
    const brief: StoredBrief = await response.json();
    const pr = { ...brief.pr, description: `![Overview image](${imageUrl})` };
    const summaryMedia = { shown: [{ key: imageUrl, position: "after-lede" }] };
    await route.fulfill({ response, json: { ...brief, pr, summaryMedia } });
  });
  await page.locator(`a[href*="${FIXTURE_PR_PATH}"]`).first().click();
  const image = page
    .getByTestId("brief-summary")
    .getByRole("img", { name: "Overview image" });
  await expect(image).toBeVisible();
  await expect(image).toHaveCSS("object-fit", "contain");
  await expect(page.getByTestId("media-strip")).toHaveCount(0);
  const { card, masthead, stack } = getMasthead(page);
  for (const width of DESKTOP_WIDTHS) {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await expect(async () => {
      const picture = await readBox(image);
      const stats = await readBox(card);
      const frame = await readBox(image.locator(".."));
      const ratio = await image.evaluate(
        (node: HTMLImageElement) => node.naturalWidth / node.naturalHeight,
      );
      const border = await image.evaluate(
        (node: HTMLImageElement) => node.offsetWidth - node.clientWidth,
      );
      expect(
        Math.abs(picture.width - border - (picture.height - border) * ratio),
      ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      expect(frame.width).toBeGreaterThanOrEqual(MIN_IMAGE_TARGET_PX);
      const grid = await readBox(masthead);
      const folds = await readBox(stack);
      expect(Math.abs(getRight(grid) - getRight(stats))).toBeLessThanOrEqual(
        EDGE_TOLERANCE_PX,
      );
      expect(getBottom(frame)).toBeLessThan(folds.y);
      expect(Math.abs(getRight(frame) - getRight(folds))).toBeLessThanOrEqual(
        EDGE_TOLERANCE_PX,
      );

      expect(getRight(frame)).toBeLessThan(stats.x);
      expect(getRight(folds)).toBeLessThan(stats.x);
      expect(Math.abs(stats.y - grid.y)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      expect(Math.abs(getBottom(folds) - getBottom(stats))).toBeLessThanOrEqual(
        EDGE_TOLERANCE_PX,
      );
    }).toPass();
  }
  await page.setViewportSize({
    width: PHONE_VIEWPORT,
    height: VIEWPORT_HEIGHT,
  });
  await expect(image).toBeVisible();
  expect(getRight(await readBox(image))).toBeLessThanOrEqual(PHONE_VIEWPORT);
  expect(getBottom(await readBox(image))).toBeLessThan(
    (await readBox(stack)).y,
  );
});

test("every open panel spans its header and only adjacent findings get rules", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDE_VIEWPORT, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const folds = page.getByTestId("masthead-folds");
  for (const name of [
    /Product diff/,
    /Intent check/,
    /Conversation/,
    /Original description/,
  ]) {
    const toggle = folds
      .getByRole("heading", { level: 2 })
      .getByRole("button", { name });
    await toggle.click();
    const panelId = await toggle.getAttribute("aria-controls");
    const panel = folds.locator(`[id="${panelId}"]`);
    await expect(panel).toBeVisible();
    // The button is only the title; the row it opens is the bar's lead.
    const lead = folds.locator(
      `section:has(> [id="${panelId}"]) > div:first-child > div:first-child`,
    );
    const head = await readBox(lead);
    const body = await readBox(panel);
    expect(Math.abs(body.width - head.width)).toBeLessThanOrEqual(
      EDGE_TOLERANCE_PX,
    );
    expect(Math.abs(body.x - head.x)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    await toggle.click();
  }

  await folds.getByRole("button", { name: /Intent check/ }).click();
  const findings = folds.locator("[data-intent-bar] h4 + ul");
  await expect(findings.locator(":scope > li + li").first()).toBeVisible();
  for (const list of await findings.all()) {
    await expect(list).toHaveCSS("border-top-width", "0px");
    await expect(list).toHaveCSS("border-bottom-width", "0px");
    const rows = list.getByRole("listitem");
    await expect(rows.first()).toHaveCSS("border-top-width", "0px");
    await expect(rows.last()).toHaveCSS("border-bottom-width", "0px");
    for (const row of await list.locator(":scope > li + li").all()) {
      await expect(row).toHaveCSS("border-top-width", "1px");
    }
  }
});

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

test("the card keeps its natural height as a fold opens and closes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const { card } = getMasthead(page);
  await expectCardAligned(page);
  const restingHeight = (await readBox(card)).height;
  const fold = page.locator("#conversation-heading");

  await fold.click();

  await expect
    .poll(async () => Math.abs((await readBox(card)).height - restingHeight))
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);

  await fold.click();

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

for (const width of [390, 1350]) {
  test(`the Intent legend fits a short viewport at ${String(width)}px`, async ({
    page,
  }) => {
    const height = 550;
    await page.setViewportSize({ width, height });
    // The popover resizes while the click's own smooth scroll still runs.
    await page.emulateMedia({ reducedMotion: "reduce" });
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

test("the card stays aligned when two open folds resize", async ({ page }) => {
  await page.setViewportSize({ width: 1350, height: VIEWPORT_HEIGHT });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const { card, stack } = getMasthead(page);
  await expectCardAligned(page);
  const height = (await readBox(card)).height;
  const intent = stack.getByRole("button", { name: /Intent check/ });
  const product = stack.getByRole("button", { name: /Product diff/ });
  await product.click();
  await intent.click();
  await expect(product).toHaveAttribute("aria-expanded", "true");
  const legend = stack.getByRole("button", { name: "What these mean" });
  await expect(legend).toBeVisible();
  const before = (await readBox(stack)).height;
  await legend.evaluate((el) => {
    el.style.marginBlockEnd = "300px";
  });
  await expect
    .poll(async () => (await readBox(stack)).height)
    .toBeGreaterThan(before + 250);
  await expect
    .poll(async () => Math.abs((await readBox(card)).height - height))
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await intent.click();
  await expect
    .poll(async () => Math.abs((await readBox(card)).height - height))
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
});
