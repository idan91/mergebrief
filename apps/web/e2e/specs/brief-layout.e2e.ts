import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  ExplanationAttemptStates,
  ExplanationVisualKinds,
} from "types/explanation";
import { ExplanationViewStates } from "contract";

import { FIXTURE_PR_PATH, FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { buildCurrentView } from "../fixtures/saved-explanation";
import { getBottom, getRight, readBox } from "../support/geometry";
import {
  gotoSettledBrief,
  waitForFirstLoad,
  waitForShortcutsBound,
} from "../support/page";

const EXPLANATION_PATH = `/api${FIXTURE_PR_PATH}/explanation`;
const PHONE_WIDTH = 390;
const WIDTHS = [1440, 1024, PHONE_WIDTH] as const;
const WIDE_WIDTH = 1920;
/** The widest the explanation and Code review grow. */
const COLUMN_MAX_PX = 1288;
const VIEWPORT_HEIGHT = 900;
const STARTED_AT = "2026-12-20T12:00:00.000Z";
/** Sub-pixel rounding of a corrected scroll. */
const PLACE_TOLERANCE_PX = 2;
/** Frames without movement that count as a finished scroll. */
const SETTLED_FRAMES = 30;
/** Room above an opened row, more than the sticky header takes. */
const ROW_CLEARANCE_PX = 200;
/** A tile wholly on screen, less the sub-pixel its scroll rounds off. */
const WHOLE_TILE_RATIO = 0.98;
/** Time for the row and the page to finish scrolling to a focused tile. */
const TILE_SCROLL_MS = 1_000;

const OFFERED = {
  state: ExplanationViewStates.ORDINARY_ONLY,
  enabled: true,
  canRequest: true,
};
const ATTEMPT = {
  id: "4",
  state: ExplanationAttemptStates.DISPATCHING,
  startedAt: STARTED_AT,
  elapsedMs: 3000,
};
const QUOTE = {
  available: true,
  quoteId: "d".repeat(64),
  expiresAt: "2099-12-20T12:00:00.000Z",
  inputTokens: 107,
  maxOutputTokens: 500,
};
const READY = buildCurrentView(STARTED_AT);
const { answer, id: resultId, ...details } = READY.result;
const OLDER = { ...details, current: false };

const MEDIA_SOURCE = "https://github.com/acme/widgets/raw/main";
const IMAGE_COUNT = 30;
const MEDIA_DESCRIPTION = [
  ...Array.from({ length: IMAGE_COUNT }, (_, index) => {
    const name = `shot-${String(index + 1)}`;
    return `![${name}](${MEDIA_SOURCE}/${name}.png)`;
  }),
  "```mermaid\nflowchart LR\n  A --> B\n```",
].join("\n\n");

/** The current explanation, with its first point shown by two of the description's images. */
function buildPicturesView() {
  const [outcome, ...rest] = answer.outcomes;
  const visual = {
    kind: ExplanationVisualKinds.PICTURES,
    caption: "The page title",
    before: `${MEDIA_SOURCE}/shot-1.png`,
    after: `${MEDIA_SOURCE}/shot-2.png`,
  };
  const outcomes = [{ ...outcome, visual }, ...rest];
  return {
    ...READY,
    result: { ...READY.result, answer: { ...answer, outcomes } },
  };
}

interface StoredBrief {
  pr: Record<string, unknown>;
}

interface Answers {
  view: unknown;
  attempt: unknown;
}

/** Answers every explanation read from `answers`, which a test changes as it goes. */
async function mockExplanation(page: Page, answers: Answers): Promise<void> {
  await page.route(
    ({ pathname }) => pathname.startsWith(EXPLANATION_PATH),
    (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === EXPLANATION_PATH) {
        return route.fulfill({ json: answers.view });
      }
      if (pathname.endsWith("/history")) {
        const results = [{ ...OLDER, id: resultId }];
        return route.fulfill({ json: { results } });
      }
      if (pathname.endsWith("/evidence")) {
        return route.fulfill({ json: { ...OLDER, answer, resultId } });
      }
      return route.fulfill({ json: answers.attempt });
    },
  );
}

/** The server prefetched its own view; a return to the tab reads the mocked one. */
async function openBrief(page: Page): Promise<void> {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
}

/** Opens the brief from Home, so its read passes the browser and can carry the Media. */
async function openMediaBrief(page: Page): Promise<void> {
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
    await route.fulfill({ response, json: { ...brief, pr } });
  });
  await page.goto("/");
  await waitForFirstLoad(page);
  await page.locator(`a[href*="${FIXTURE_PR_PATH}"]`).first().click();
  await waitForShortcutsBound(page);
}

/** Opens a row, scrolls it clear of the sticky header and returns its place on screen. */
async function openRowInView(page: Page, row: Locator): Promise<number> {
  await row.click();
  await row.evaluate((node) =>
    node.scrollIntoView({ block: "start", behavior: "instant" }),
  );
  await page.evaluate(
    (top) => window.scrollBy({ top, behavior: "instant" }),
    -ROW_CLEARANCE_PX,
  );
  // At phone width the page can still move a few pixels after the scroll.
  await row.evaluate(async (node, frames) => {
    let still = 0;
    let last = node.getBoundingClientRect().y;
    while (still < frames) {
      await new Promise(requestAnimationFrame);
      const { y } = node.getBoundingClientRect();
      still = y === last ? still + 1 : 0;
      last = y;
    }
  }, SETTLED_FRAMES);
  return (await readBox(row)).y;
}

function getRegions(page: Page) {
  const masthead = page.getByTestId("masthead");
  return {
    masthead,
    slot: page.getByRole("region", { name: "High-level explanation" }),
    summary: page.getByTestId("brief-summary"),
    stats: page.getByTestId("stats-card"),
    title: masthead.getByRole("heading", { name: "Code review" }),
    folds: page.getByTestId("masthead-folds"),
    overview: masthead.getByRole("heading", { name: "Overview", exact: true }),
    toolbar: page.getByTestId("reading-toolbar"),
  };
}

const UNEXPLAINED_STATES = [
  {
    name: "off",
    view: { ...OFFERED, state: ExplanationViewStates.DISABLED, enabled: false },
  },
  { name: "offered", view: OFFERED, text: "Explain this pull request" },
  {
    name: "running",
    view: { ...OFFERED, attempt: ATTEMPT },
    text: "Writing the explanation…",
  },
  {
    name: "failed",
    view: {
      ...OFFERED,
      attempt: { ...ATTEMPT, state: ExplanationAttemptStates.FAILED },
    },
    text: "Try again",
  },
] as const;

const EXPLAINED_STATES = [
  {
    name: "outdated",
    view: { ...OFFERED, state: ExplanationViewStates.HISTORICAL },
    text: "This explanation may be out of date.",
  },
  { name: "ready", view: READY, text: "Show snippets", folded: true },
] as const;

const FOLD_ROWS = ["Product diff", "Intent check", "Conversation"];

async function expectSameEdges(outer: Locator, inner: Locator): Promise<void> {
  const frame = await readBox(outer);
  const box = await readBox(inner);
  expect(box.x).toBeCloseTo(frame.x, 0);
  expect(getRight(box)).toBeCloseTo(getRight(frame), 0);
}

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test("a wide screen caps the page once it has an explanation", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDE_WIDTH, height: VIEWPORT_HEIGHT });
  const answers: Answers = { view: OFFERED, attempt: ATTEMPT };
  await mockExplanation(page, answers);
  for (const state of UNEXPLAINED_STATES) {
    answers.view = state.view;
    await openBrief(page);
    await test.step(state.name, async () => {
      const { masthead, toolbar } = getRegions(page);
      await expectSameEdges(toolbar, masthead);
    });
  }
  for (const state of EXPLAINED_STATES) {
    answers.view = state.view;
    await openBrief(page);
    const { slot, folds, toolbar } = getRegions(page);
    await expect(slot.getByText(state.text)).toBeVisible();

    await test.step(state.name, async () => {
      const frame = await readBox(toolbar);
      for (const column of [slot, folds]) {
        const box = await readBox(column);
        expect(box.width).toBeCloseTo(COLUMN_MAX_PX, 0);
        const before = box.x - frame.x;
        const after = getRight(frame) - getRight(box);
        expect(Math.abs(before - after)).toBeLessThan(PLACE_TOLERANCE_PX);
      }
    });
  }
});

for (const width of WIDTHS) {
  test(`without an explanation the stats lead or stand beside the Overview at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    const answers: Answers = { view: OFFERED, attempt: ATTEMPT };
    await mockExplanation(page, answers);
    for (const state of UNEXPLAINED_STATES) {
      answers.view = state.view;
      await openBrief(page);
      const regions = getRegions(page);
      if ("text" in state) {
        await expect(regions.slot.getByText(state.text)).toBeVisible();
        await expectSameEdges(regions.masthead, regions.slot);
      } else {
        await expect(regions.slot).toHaveCount(0);
      }

      await test.step(state.name, async () => {
        const rows = regions.folds.getByRole("heading", { level: 2 });
        await expect(rows).toHaveText([
          ...FOLD_ROWS.map((name) => new RegExp(name)),
          /Original description/,
        ]);
        await expect(regions.title).toHaveCount(0);
        await expect(regions.summary).toBeVisible();
        const beside = width === WIDTHS[0];
        await expect(regions.stats).toBeVisible({ visible: beside });
        await expect(page.getByTestId("masthead-facts")).toBeVisible({
          visible: !beside,
        });
        if (beside) {
          const stats = await readBox(regions.stats);
          const lead = await readBox(regions.overview);
          expect(stats.x).toBeGreaterThan(getRight(await readBox(rows.last())));
          expect(stats.y).toBeLessThan(getBottom(lead));
        }
        await expectNoSidewaysScroll(page);
      });
    }
  });

  test(`an explanation keeps one layout, current or older, at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    const answers: Answers = { view: OFFERED, attempt: ATTEMPT };
    await mockExplanation(page, answers);
    for (const state of EXPLAINED_STATES) {
      const folded = "folded" in state;
      answers.view = state.view;
      await openBrief(page);
      const regions = getRegions(page);
      await expect(regions.slot.getByText(state.text)).toBeVisible();

      await test.step(state.name, async () => {
        const rows = regions.folds.getByRole("heading", { level: 2 });
        await expect(rows).toContainText([
          "Split",
          "Review progress",
          ...(width === PHONE_WIDTH ? [] : ["Generated by"]),
          ...FOLD_ROWS,
          ...(folded ? ["Brief overview"] : []),
          "Original description",
        ]);
        await expect(regions.summary).toBeVisible({ visible: !folded });

        const aligned = [regions.folds, regions.slot];
        if (width !== PHONE_WIDTH) {
          aligned.push(regions.toolbar);
        }
        for (const region of aligned) {
          await expectSameEdges(regions.masthead, region);
        }
        const title = await readBox(regions.title);
        expect(title.x).toBeCloseTo((await readBox(regions.masthead)).x, 0);
        await expectNoSidewaysScroll(page);
      });
    }
  });

  test(`a request moves nothing until its explanation lands at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    const answers: Answers = { view: OFFERED, attempt: ATTEMPT };
    await mockExplanation(page, answers);
    await page.route(`**${EXPLANATION_PATH}/estimate*`, (route) =>
      route.fulfill({ json: QUOTE }),
    );
    await openBrief(page);
    const { slot, folds, overview, title } = getRegions(page);
    const place = await readBox(folds);

    await slot
      .getByRole("button", { name: "Explain this pull request" })
      .click();
    await expect(slot.getByText("Writing the explanation…")).toBeVisible();
    await expect(slot).toBeFocused();
    expect(await readBox(folds)).toEqual(place);
    await expect(title).toHaveCount(0);

    answers.view = READY;
    answers.attempt = { ...ATTEMPT, state: ExplanationAttemptStates.COMPLETED };
    await expect(slot.getByText("Show snippets")).toBeVisible();
    await expect(title).toBeAttached();
    await expect(overview).toHaveCount(0);
  });

  test(`an automatic run keeps the reader's row at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    const reader = { ...OFFERED, canRequest: false };
    const answers: Answers = {
      view: { ...reader, awaitsAutomatic: true },
      attempt: ATTEMPT,
    };
    await mockExplanation(page, answers);
    await openBrief(page);
    const { folds, slot, title } = getRegions(page);
    const intent = folds.getByRole("button", { name: /Intent check/ });
    const place = await openRowInView(page, intent);
    const readMove = async () => Math.abs((await readBox(intent)).y - place);

    answers.view = { ...reader, attempt: ATTEMPT };
    await expect(slot.getByText("Writing the explanation…")).toBeAttached();
    expect(await readMove()).toBeLessThan(PLACE_TOLERANCE_PX);

    answers.view = READY;
    answers.attempt = { ...ATTEMPT, state: ExplanationAttemptStates.COMPLETED };
    await expect(title).toBeAttached();
    await expect(intent).toHaveAttribute("aria-expanded", "true");
    await expect(intent).toBeFocused();
    expect(await readMove()).toBeLessThan(PLACE_TOLERANCE_PX);
  });

  test(`an arriving explanation keeps the reader's row at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    const answers: Answers = {
      view: { ...OFFERED, attempt: ATTEMPT },
      attempt: ATTEMPT,
    };
    await mockExplanation(page, answers);
    await openBrief(page);
    const { slot, folds } = getRegions(page);
    await expect(slot.getByText("Writing the explanation…")).toBeVisible();

    const product = folds.getByRole("button", { name: /Product diff/ });
    const intent = folds.getByRole("button", { name: /Intent check/ });
    await product.click();
    const place = await openRowInView(page, intent);

    answers.view = READY;
    answers.attempt = { ...ATTEMPT, state: ExplanationAttemptStates.COMPLETED };
    await expect(slot.getByText("Show snippets")).toBeAttached();

    await expect(product).toHaveAttribute("aria-expanded", "true");
    await expect(intent).toHaveAttribute("aria-expanded", "true");
    await expect(intent).toBeFocused();
    const moved = Math.abs((await readBox(intent)).y - place);
    expect(moved).toBeLessThan(PLACE_TOLERANCE_PX);
  });

  test(`the Media row holds one line of thumbnails at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await mockExplanation(page, { view: READY, attempt: ATTEMPT });
    await openMediaBrief(page);
    const { slot, folds } = getRegions(page);
    await expect(slot.getByText("Show snippets")).toBeAttached();
    await expect(page.getByTestId("media-strip")).toHaveCount(0);

    const row = folds.getByRole("button", { name: /^Media/ });
    await expect(row).toHaveAccessibleDescription("30 images, 1 diagram");
    await expect(row).toHaveAttribute("aria-expanded", "false");
    const tiles = folds.getByTestId("media-tile");
    await expect(tiles.first()).toBeHidden();
    await row.click();
    await expect(tiles.first()).toBeVisible();

    const line = await tiles
      .first()
      .locator("..")
      .evaluate((node) => ({
        tops: new Set(
          [...node.children].map((tile) => tile.getBoundingClientRect().top),
        ).size,
        scrolls: node.scrollWidth > node.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      }));
    expect(line).toEqual({ tops: 1, scrolls: true, pageOverflow: 0 });

    const last = tiles.last().getByRole("button");
    // The router's scroll reset on arrival can land after the first focus.
    await expect(async () => {
      await last.blur();
      await last.focus();
      await expect(last).toBeInViewport({
        ratio: WHOLE_TILE_RATIO,
        timeout: TILE_SCROLL_MS,
      });
    }).toPass();
    await last.press("Enter");
    const viewer = page.getByRole("dialog");
    await expect(viewer).toContainText("31 of 31");
    await page.keyboard.press("Escape");
    await expect(last).toBeFocused();
  });

  test(`an explanation shows the author's pictures at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await mockExplanation(page, {
      view: buildPicturesView(),
      attempt: ATTEMPT,
    });
    await openMediaBrief(page);
    const { slot } = getRegions(page);
    const figure = slot.getByRole("figure", { name: "The page title" });
    const pictures = figure.getByRole("img");
    await expect(pictures).toHaveCount(2);
    const before = await readBox(pictures.first());
    const after = await readBox(pictures.last());
    if (width === PHONE_WIDTH) {
      expect(after.y).toBeGreaterThan(getBottom(before));
    } else {
      expect(after.x).toBeGreaterThan(getRight(before));
      expect(after.y).toBeCloseTo(before.y, 0);
    }
    await expectNoSidewaysScroll(page);

    const opener = figure.getByRole("button", { name: /shot-2/ });
    await opener.click();
    const viewer = page.getByRole("dialog");
    await expect(viewer).toContainText("2 of 31");
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  });
}
