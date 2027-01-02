import { expect, test, type Page } from "@playwright/test";
import { countBriefChunkLayouts } from "brief-core/chunk-layout";
import type { StoredBrief } from "brief-core/artifact";
import {
  FIXTURE_BASE_SHA,
  FIXTURE_PR_PATH,
  FIXTURE_REV2_HEAD,
  FIXTURE_ROUTE_REV2,
} from "../fixtures/ids";
import {
  MEDIA_PR_NUMBER,
  MEDIA_REPO_ID,
  MEDIA_SOURCE,
} from "../fixtures/inbox";
import { EDGE_TOLERANCE_PX, getBottom, readBox } from "../support/geometry";
import {
  storePhoneCodeShown,
  waitForFirstLoad,
  waitForShortcutsBound,
  waitForSettledDiffs,
} from "../support/page";

const DESKTOP = { width: 1920, height: 1050 };
const PHONE = { width: 390, height: 844 };
const MEDIA_ROUTE = `/repos/${String(MEDIA_REPO_ID)}/pulls/${String(MEDIA_PR_NUMBER)}?rev=2`;
const API_PATH = `/api${FIXTURE_PR_PATH}`;
const SPAN = `base=${FIXTURE_BASE_SHA}&head=${FIXTURE_REV2_HEAD}`;

async function holdResponses(page: Page, pattern: RegExp) {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("a settled Brief has its colours when the highlighter starts late", async ({
  page,
}) => {
  const releaseHighlighter = await holdResponses(page, /\/worker-[^/]*\.js$/);
  await page.goto(FIXTURE_ROUTE_REV2);
  await waitForShortcutsBound(page);
  const waiting = page.locator('main tbody[data-tokens="on-the-way"]').first();
  await expect(waiting).toBeAttached();
  await expect(waiting.locator("[data-line-kind] td").last()).not.toHaveCSS(
    "color",
    "rgba(0, 0, 0, 0)",
  );

  releaseHighlighter();
  await waitForSettledDiffs(page);

  const coloured = page.locator('main td span[class*="syn-"]');
  expect(await coloured.count()).toBeGreaterThan(0);
});

for (const path of [MEDIA_ROUTE, FIXTURE_ROUTE_REV2]) {
  test(`direct navigation to ${path} paints the inline legend before fonts and hydration`, async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.route(`${MEDIA_SOURCE}/*.png`, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"></svg>',
      }),
    );
    const releaseScripts = await holdResponses(page, /\.js$/);
    const releaseFonts = await holdResponses(page, /\.woff2$/);
    await page.goto(path, { waitUntil: "commit" });
    const legend = page.getByTestId("stats-card").getByRole("list");
    await expect(legend).toBeVisible();
    const first = await legend.evaluate(
      (list) => getComputedStyle(list).flexDirection,
    );
    expect(first).toBe("row");
    releaseFonts();
    await page.evaluate(() => document.fonts.ready);
    await expect(legend).toHaveCSS("flex-direction", "row");
    releaseScripts();
    await waitForShortcutsBound(page);
    await expect(legend).toHaveCSS("flex-direction", "row");
  });
}

for (const name of ["Filter threads", "Risk attributes"]) {
  test(`${name} stays at the bottom of scrolled Brief controls`, async ({
    page,
  }) => {
    const risk = name === "Risk attributes";
    await page.setViewportSize(PHONE);
    await page.route(`${MEDIA_SOURCE}/*.png`, (route) => route.abort());
    await page.goto(risk ? MEDIA_ROUTE : FIXTURE_ROUTE_REV2);
    await waitForShortcutsBound(page);
    await page
      .getByRole("button", { name: "Brief controls", exact: true })
      .click();

    const sheet = page.getByTestId("brief-controls-sheet");
    const trigger = risk
      ? sheet.getByRole("button", { name })
      : sheet
          .getByText(name, { exact: true })
          .locator("..")
          .getByRole("button");
    await trigger.click();

    const panel = sheet.locator("[data-sheet]");
    await expect(panel).toBeVisible();
    const bottom = getBottom(await readBox(sheet));
    await expect
      .poll(async () => {
        const edge = getBottom(await readBox(panel));
        return Math.abs(edge - bottom);
      })
      .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  });
}

test("keeps the details button and risk row stable through hydration", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.route(`${MEDIA_SOURCE}/*.png`, (route) => route.abort());
  const release = await holdResponses(page, /\.js$/);
  await page.goto(MEDIA_ROUTE, { waitUntil: "commit" });
  const details = page
    .getByTestId("stats-card")
    .locator("[data-brief-details-trigger]");
  const surface = page.getByRole("region", { name: /Risk surface of/ }).first();
  const path = surface.getByRole("button", { name: "README.md" });
  const badge = surface.locator("[data-source]").first();
  await expect(details).toBeVisible();
  const toolbar = page.getByTestId("reading-toolbar");
  await expect(
    toolbar.getByRole("button", { name: /Risk attributes/ }),
  ).toBeVisible();
  await expect(path).toBeVisible();
  await expect(badge).toHaveAttribute("data-source", "repo-policy");
  await expect(badge).toHaveCSS("border-top-style", "dashed");

  const samples = await page.evaluateHandle(() => {
    const frames = new Set<string>();
    let frame = 0;
    function sample() {
      const trigger = document.querySelector(
        '[data-testid="stats-card"] [data-brief-details-trigger]',
      )!;
      const file = document.querySelector(
        '[role="region"] li button:has(bdi)',
      )!;
      const icon = getComputedStyle(trigger);
      const link = getComputedStyle(file);
      frames.add(
        JSON.stringify([
          icon.borderColor,
          icon.borderRadius,
          link.fontFamily,
          link.fontSize,
          link.textDecorationLine,
        ]),
      );
      frame = requestAnimationFrame(sample);
    }
    sample();
    return () => {
      cancelAnimationFrame(frame);
      return Array.from(frames);
    };
  });
  release();
  await waitForShortcutsBound(page);
  await expect(badge).toHaveCSS("border-top-style", "dashed");
  await expect(path).toHaveCSS("text-decoration-line", "none");
  const styles = await samples.evaluate((stop) => stop());
  await samples.dispose();
  expect(styles).toHaveLength(1);
});

async function serveStoredCounts(page: Page) {
  const briefResponse = await page.request.get(`${API_PATH}/brief?${SPAN}`);
  const brief: StoredBrief = await briefResponse.json();
  const diff = await page.request.get(`${API_PATH}/diff?${SPAN}`);
  const layout = countBriefChunkLayouts(await diff.text(), {
    chunks: brief.chunks,
    unattributed: brief.unattributed ?? [],
  });
  expect(layout.chunks["c1"]?.expandRows).toBe(1);
  await page.route(`**${API_PATH}/brief-layout?*`, (route) =>
    route.fulfill({ json: { layout } }),
  );
}

for (const viewport of [DESKTOP, PHONE]) {
  for (const stored of [true, false]) {
    test(`holds the first visible card at ${String(viewport.width)}px with ${stored ? "stored" : "estimated"} counts`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await storePhoneCodeShown(page);
      const release = await holdResponses(page, /\/diff\?/);
      if (stored) {
        await page.goto("/");
        await waitForFirstLoad(page);
        await serveStoredCounts(page);
        await page.locator(`a[href*="${FIXTURE_PR_PATH}"]`).first().click();
      } else {
        await page.goto(FIXTURE_ROUTE_REV2, { waitUntil: "domcontentloaded" });
      }
      await waitForShortcutsBound(page);
      const chunk = page.getByTestId("brief-chunk").first();
      await expect(chunk.getByTestId("skeleton-rows")).toHaveAttribute(
        "data-ink",
        stored ? "mirror" : "neutral",
      );
      await page.evaluate(() => document.fonts.ready);
      if (viewport === PHONE) {
        await chunk.evaluate((element) =>
          element.scrollIntoView({ block: "center", behavior: "instant" }),
        );
      }
      await expect(chunk).toBeInViewport();
      const samples = await chunk.evaluateHandle((element) => {
        const frames: { top: number; height: number; hasCode: boolean }[] = [];
        let frame = 0;
        function sample() {
          const rect = element.getBoundingClientRect();
          frames.push({
            top: rect.top,
            height: rect.height,
            hasCode: element.querySelector("tbody tr") !== null,
          });
          frame = requestAnimationFrame(sample);
        }
        sample();
        return () => {
          cancelAnimationFrame(frame);
          return frames;
        };
      });
      release();
      await expect(chunk.locator("tbody tr").first()).toBeVisible();
      await waitForSettledDiffs(page);
      const frames = await samples.evaluate(async (stop) => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        return stop();
      });
      await samples.dispose();
      const tops = frames.map((frame) => frame.top);
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(
        EDGE_TOLERANCE_PX,
      );
      const heights = frames.map((frame) => frame.height);
      if (viewport === DESKTOP) {
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(
          EDGE_TOLERANCE_PX,
        );
      } else {
        // Long lines can wrap beyond the estimate, but the very first
        // table frame must already have the final height.
        const initial = heights[0]!;
        const final = heights.at(-1)!;
        expect(final).toBeGreaterThanOrEqual(initial);
        expect(frames.at(-1)?.hasCode).toBe(true);
        for (const frame of frames) {
          const target = frame.hasCode ? final : initial;
          expect(Math.abs(frame.height - target)).toBeLessThanOrEqual(
            EDGE_TOLERANCE_PX,
          );
        }
      }
    });
  }
}
