import { test, expect, type Page } from "@playwright/test";
import {
  FIXTURE_BASE_SHA,
  FIXTURE_REV2_HEAD,
  FIXTURE_ROUTE_REV2,
} from "../fixtures/ids";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { gotoSettledBrief } from "../support/page";

const DESKTOP = { width: 1380, height: 940 };
const PHONE = { width: 390, height: 844 };
const NARROW = { width: 320, height: 680 };
const LANDSCAPE = { width: 844, height: 390 };
const POSITION_TOLERANCE = 4;
const LANDING_MS = 1_000;
const TITLE = "Find a flag by its ID";

async function openExplanation(page: Page) {
  const baseSha = FIXTURE_BASE_SHA,
    headSha = FIXTURE_REV2_HEAD;
  const now = "2026-12-20T12:00:00.000Z";
  const result = {
    current: true,
    id: "15",
    baseSha,
    headSha,
    mergeBaseSha: baseSha,
    headIndex: 2,
    generatedAt: now,
    provider: "openai",
    model: "gpt-6.3-astra",
    effort: "medium",
    briefDigest: "b",
    packetDigest: "p",
    configurationDigest: "c",
    promptDigest: "q",
    filterDigest: "f",
    sources: [
      { kind: "request", reference: "request", version: "1", observedAt: now },
    ],
    answer: {
      headline:
        "Reviewers can look up a risk flag directly by its ID or group.",
      summary: "Before, each lookup walked the whole list.",
      outcomes: [
        {
          id: "1",
          title: TITLE,
          explanation:
            "The Brief view now stores two indexes alongside its list of flags.",
          first: {
            path: "apps/web/src/features/brief/viewModel.ts",
            ref: headSha,
            side: "new",
            kind: "code",
            hunk: 1,
            startId: 1,
            endId: 1,
            startLine: 37,
            endLine: 37,
            lines: ["  flagsById: Map<string, RiskFlag>;"],
          },
          related: [],
          gaps: [],
        },
      ],
    },
  };
  await page.route("**/explanation?*", (route) =>
    route.fulfill({
      json: { state: "current", enabled: true, canRequest: false, result },
    }),
  );
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
}

for (const viewport of [DESKTOP, PHONE, NARROW, LANDSCAPE]) {
  test(`Back restores the selected evidence at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openExplanation(page);
    const card = page.getByRole("article", { name: TITLE });
    const opener = card.getByRole("button", { name: "View code" });
    await card.getByRole("button", { name: "Snippet", exact: true }).click();
    await opener.focus();
    const top = await opener.evaluate((e) => e.getBoundingClientRect().top);
    const start = page.url();
    await opener.press("Enter");
    await expect(page).toHaveURL(/[?&]l=.*R37/);
    await expect(
      page.locator("tr:has(> td[data-line-new='37'])").first(),
    ).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(start);
    await expect(opener).toBeFocused();
    await expect(card.getByRole("button", { expanded: true })).toBeVisible();
    await expect
      .poll(async () =>
        Math.abs(
          top - (await opener.evaluate((e) => e.getBoundingClientRect().top)),
        ),
      )
      .toBeLessThan(POSITION_TOLERANCE);
    await expect(opener).toBeInViewport();
  });
}

for (const viewport of [DESKTOP, PHONE, NARROW, LANDSCAPE]) {
  test(`the bar leads back to the outcome at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openExplanation(page);
    const card = page.getByRole("article", { name: TITLE });
    const opener = card.getByRole("button", { name: "View code" });
    const bar = page.getByRole("button", {
      name: `Back to explanation ${TITLE}`,
    });
    const start = page.url();
    await expect(bar).toHaveCount(0);

    await opener.click();
    await expect(page).toHaveURL(/[?&]l=.*R37/);
    await expect(bar).toBeVisible();
    await expect(bar).toBeInViewport({ ratio: 1 });
    await expectNoSeriousAxeViolations(page, testInfo, "Return bar", {
      include: "[data-testid=return-bar]",
    });

    await bar.click();
    await expect(page).toHaveURL(start);
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport();
    await expect(bar).toHaveCount(0);
  });
}

test("the bar leaves Focus on its way back", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openExplanation(page);
  const card = page.getByRole("article", { name: TITLE });
  const opener = card.getByRole("button", { name: "View code" });
  const bar = page.getByRole("button", { name: /^Back to explanation/ });
  const start = page.url();

  await opener.click();
  await expect(bar).toBeVisible();
  await page.keyboard.press("z");
  await expect(page).toHaveURL(/focus/);
  await bar.click();
  await expect(page).toHaveURL(start);
  await expect(opener).toBeFocused();
  await expect(opener).toBeInViewport();
});

test("the bar hides beside its outcome and skips later history entries", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openExplanation(page);
  const card = page.getByRole("article", { name: TITLE });
  const opener = card.getByRole("button", { name: "View code" });
  const bar = page.getByRole("button", { name: /^Back to explanation/ });
  const start = page.url();

  await opener.click();
  await expect(bar).toBeVisible();
  // A scripted scroll sent while the opened line is still landing is undone.
  await expect(async () => {
    await opener.evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await expect(bar).toBeHidden({ timeout: LANDING_MS });
  }).toPass();

  // The URL already names these lines, so this opening adds no entry.
  await opener.click();
  await expect(bar).toBeVisible();
  await bar.click();
  await expect(opener).toBeFocused();
  await expect(bar).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(start);
  await opener.click();
  await expect(bar).toBeVisible();
  await page.goBack();
  await expect(opener).toBeFocused();
  await expect(bar).toHaveCount(0);
});

test("Back reopens Changes at the invoking control", async ({ page }) => {
  await gotoSettledBrief(
    page,
    FIXTURE_ROUTE_REV2 + "&view=changes&compare=previous-brief",
  );
  const opener = page
    .getByRole("button", { name: /Show in Full brief,/ })
    .first();
  await opener.focus();
  const start = page.url();
  await opener.press("Enter");
  await expect(page.getByTestId("reading-toolbar")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(start);
  await expect(opener).toBeFocused();
  await expect(opener).toBeInViewport();
});
