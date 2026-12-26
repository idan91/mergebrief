import { expect, test, type Page } from "@playwright/test";
import { CombinedAttemptStates } from "types/combined";
import { CombinedViewStates } from "contract";

import { FIXTURE_PR_PATH, FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { buildCurrentView } from "../fixtures/saved-combined";
import { getRight, readBox } from "../support/geometry";
import {
  gotoSettledBrief,
  waitForFirstLoad,
  waitForShortcutsBound,
} from "../support/page";

const COMBINED_SEGMENT = "/combined";
const PHONE_WIDTH = 390;
const WIDTHS = [1440, 1024, PHONE_WIDTH] as const;
const WIDE_WIDTH = 1920;
/** The widest the explanation and Code review grow. */
const COLUMN_MAX_PX = 1288;
const VIEWPORT_HEIGHT = 900;
const STARTED_AT = "2026-12-20T12:00:00.000Z";
/** Sub-pixel rounding of a corrected scroll. */
const PLACE_TOLERANCE_PX = 2;
/** A tile wholly on screen, less the sub-pixel its scroll rounds off. */
const WHOLE_TILE_RATIO = 0.98;
/** Time for the row and the page to finish scrolling to a focused tile. */
const TILE_SCROLL_MS = 1_000;

const OFFERED = {
  state: CombinedViewStates.ORDINARY_ONLY,
  enabled: true,
  canRequest: true,
};
const ATTEMPT = {
  id: "4",
  state: CombinedAttemptStates.DISPATCHING,
  startedAt: STARTED_AT,
  elapsedMs: 3000,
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
    ({ pathname }) => pathname.includes(COMBINED_SEGMENT),
    (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.endsWith(COMBINED_SEGMENT)) {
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

function getRegions(page: Page) {
  const masthead = page.getByTestId("masthead");
  return {
    masthead,
    slot: page.getByRole("region", { name: "High-level explanation" }),
    summary: page.getByTestId("brief-summary"),
    title: masthead.getByRole("heading", { name: "Code review" }),
    folds: page.getByTestId("masthead-folds"),
    toolbar: page.getByTestId("reading-toolbar"),
  };
}

const STATES = [
  {
    name: "off",
    view: { ...OFFERED, state: CombinedViewStates.DISABLED, enabled: false },
  },
  { name: "offered", view: OFFERED, text: "Explain this pull request" },
  {
    name: "running",
    view: { ...OFFERED, attempt: ATTEMPT },
    text: "Writing the explanation…",
  },
  {
    name: "outdated",
    view: { ...OFFERED, state: CombinedViewStates.HISTORICAL },
    text: "This explanation may be out of date.",
  },
  { name: "ready", view: READY, text: "Show snippets", folded: true },
] as const;

test("a wide screen caps and centres the column in every explanation state", async ({
  page,
}) => {
  await page.setViewportSize({ width: WIDE_WIDTH, height: VIEWPORT_HEIGHT });
  const answers: Answers = { view: OFFERED, attempt: ATTEMPT };
  await mockExplanation(page, answers);
  for (const state of STATES) {
    answers.view = state.view;
    await openBrief(page);
    const regions = getRegions(page);
    const columns = [regions.folds];
    if ("text" in state) {
      await expect(regions.slot.getByText(state.text)).toBeVisible();
      columns.push(regions.slot);
    }

    await test.step(state.name, async () => {
      const toolbar = await readBox(regions.toolbar);
      for (const column of columns) {
        const box = await readBox(column);
        expect(box.width).toBeCloseTo(COLUMN_MAX_PX, 0);
        const before = box.x - toolbar.x;
        const after = getRight(toolbar) - getRight(box);
        expect(Math.abs(before - after)).toBeLessThan(PLACE_TOLERANCE_PX);
      }
    });
  }
});

for (const width of WIDTHS) {
  test(`every explanation state keeps one layout at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    const answers: Answers = { view: OFFERED, attempt: ATTEMPT };
    await mockExplanation(page, answers);
    for (const state of STATES) {
      const folded = "folded" in state;
      answers.view = state.view;
      await openBrief(page);
      const regions = getRegions(page);
      if ("text" in state) {
        await expect(regions.slot.getByText(state.text)).toBeVisible();
      } else {
        await expect(regions.slot).toHaveCount(0);
      }

      await test.step(state.name, async () => {
        const rows = regions.folds.getByRole("heading", { level: 2 });
        await expect(rows).toContainText([
          "Split",
          "Review progress",
          ...(width === PHONE_WIDTH ? [] : ["Generated by"]),
          "Product diff",
          "Intent check",
          "Conversation",
          ...(folded ? ["Brief overview"] : []),
          "Original description",
        ]);
        await expect(regions.summary).toBeVisible({ visible: !folded });

        const masthead = await readBox(regions.masthead);
        const aligned = [regions.folds];
        if (state.name !== "off") {
          aligned.push(regions.slot);
        }
        if (width !== PHONE_WIDTH) {
          aligned.push(regions.toolbar);
        }
        for (const region of aligned) {
          const box = await readBox(region);
          expect(box.x).toBeCloseTo(masthead.x, 0);
          expect(getRight(box)).toBeCloseTo(getRight(masthead), 0);
        }
        const title = await readBox(regions.title);
        expect(title.x).toBeCloseTo(masthead.x, 0);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }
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
    await intent.click();
    await intent.evaluate((node) =>
      node.scrollIntoView({ block: "start", behavior: "instant" }),
    );
    await page.evaluate(() =>
      window.scrollBy({ top: -200, behavior: "instant" }),
    );
    const place = (await readBox(intent)).y;

    answers.view = READY;
    answers.attempt = { ...ATTEMPT, state: CombinedAttemptStates.COMPLETED };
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
    await expect(row).toContainText("30 images, 1 diagram");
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
}
