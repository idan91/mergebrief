import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { EXPECTED_VIEWER_HEADER } from "contract";
import { HttpMethods, HttpStatuses, type HttpMethod } from "types/http";
import { combinedSavedSchema } from "../../src/features/settings/schemas";
import { setPlanSchema } from "../../src/features/review/session/plans/schemas";
import {
  FIXTURE_BASE_SHA,
  FIXTURE_PR_PATH,
  FIXTURE_REV2_HEAD,
  FIXTURE_ROUTE_REV2,
} from "../fixtures/ids";
import { TITLE_OUTCOME } from "../fixtures/saved-combined";
import {
  E2E_BASE_URL,
  E2E_OPERATOR,
  E2E_OWNER_USER_ID,
  buildStorageState,
} from "../harness/env";
import {
  seedSavedCombined,
  removeSavedCombined,
} from "../harness/saved-combined";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { gotoSettledBrief, waitForShortcutsBound } from "../support/page";

const PHONE = { width: 390, height: 844 };
const SPAN = { base: FIXTURE_BASE_SHA, head: FIXTURE_REV2_HEAD };
const COMBINED = `/api${FIXTURE_PR_PATH}/combined`;
const PLANS = `/api${FIXTURE_PR_PATH}/session/plans`;
const TITLE_CODE = '<h1 className={styles["title"]}>{brief.pr.title}</h1>';

async function readFor(
  request: APIRequestContext,
  viewer: bigint,
  path: string,
): Promise<unknown> {
  const response = await request.get(path, {
    params: SPAN,
    headers: { [EXPECTED_VIEWER_HEADER]: String(viewer) },
  });
  await expect(response).toBeOK();
  expect(response.headers()["cache-control"]).toContain("no-store");
  return response.json();
}

async function writePlan(button: Locator, method: HttpMethod) {
  const reply = button.page().waitForResponse((response) => {
    const { pathname } = new URL(response.url());
    const matches =
      response.request().method() === method &&
      pathname.startsWith(`${PLANS}/`);
    return matches;
  });
  await button.click();
  const response = await reply;
  expect(response.status()).toBe(HttpStatuses.OK);
  return response;
}

async function openMyReview(page: Page) {
  await page.reload();
  await waitForShortcutsBound(page);
  await page
    .getByRole("button", { name: /My review/ })
    .first()
    .click();
  const review = page.getByRole("dialog", { name: "My review" });
  await expect(
    review.getByRole("button", { name: "New question" }),
  ).toBeVisible();
  return review;
}

async function disableCombinedDisplay(request: APIRequestContext) {
  const path = "/api/instance-settings/combined-policy";
  const reading = await request.get(path);
  await expect(reading).toBeOK();
  const { revision, value } = combinedSavedSchema.parse(await reading.json());
  const saved = await request.put(path, {
    headers: { origin: E2E_BASE_URL },
    data: { readRevision: revision, value: { ...value, display: false } },
  });
  await expect(saved).toBeOK();
}

async function checkDisabledDisplay(page: Page) {
  const viewer = E2E_OPERATOR.userId;
  expect(await readFor(page.request, viewer, COMBINED)).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
  });
  const retained = await readFor(page.request, viewer, PLANS);
  expect(retained).toMatchObject({ plans: [{ choice: "enough-for-now" }] });
  const body = JSON.stringify(retained);
  expect(body).not.toContain(TITLE_OUTCOME.title);
  expect(body).not.toContain(TITLE_OUTCOME.explanation);
  await expect(
    page.getByText(TITLE_OUTCOME.title, { exact: true }),
  ).toHaveCount(0);
}

async function revisitTitle(page: Page, id: string) {
  const article = page.getByRole("article", { name: TITLE_OUTCOME.title });
  await article.getByRole("button", { name: "Snippet", exact: true }).click();
  await expect(article.locator("pre code")).toHaveText(TITLE_CODE);
  const addition = page
    .locator('[data-line-kind="add"]')
    .filter({ hasText: TITLE_CODE });
  await expect(addition).toBeVisible();

  const opener = article.getByRole("button", { name: "View code" });
  await opener.focus();
  await opener.press("Enter");
  await expect(page).toHaveURL(/[?&]l=.*R75/);
  await expect(addition).toBeInViewport();
  await page.goBack();
  await expect(opener).toBeFocused();
  await expect(article.locator("pre code")).toHaveText(TITLE_CODE);

  await article.getByRole("button", { name: "Save for my review" }).click();
  const created = await writePlan(
    page.getByRole("menuitem", { name: "Revisit" }),
    HttpMethods.PUT,
  );
  const target = { kind: "outcome", id: `${id}:${TITLE_OUTCOME.id}` };
  const creation: unknown = created.request().postDataJSON();
  expect(creation).toEqual({ choice: "revisit", target });
  const { plan } = setPlanSchema.parse(await created.json());
  expect(plan).toMatchObject({
    choice: "revisit",
    original: {
      target,
      revision: { baseSha: SPAN.base, headSha: SPAN.head, headIndex: 2 },
      evidence: [expect.stringContaining(TITLE_OUTCOME.first.path)],
    },
  });
  await expect(
    article.getByRole("button", { name: "Revisit", pressed: true }),
  ).toBeVisible();

  return plan;
}

test("a reviewer saves a private plan from a current Combined outcome", async ({
  page,
  request,
}, testInfo) => {
  const id = seedSavedCombined();
  try {
    const viewer = E2E_OPERATOR.userId;
    const state = buildStorageState(E2E_OPERATOR.cookie);
    await page.context().addCookies(state.cookies);
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const current = await readFor(page.request, viewer, COMBINED);
    expect(current).toMatchObject({
      state: "current",
      canRequest: false,
      result: {
        id,
        current: true,
        baseSha: SPAN.base,
        headSha: SPAN.head,
        answer: { outcomes: [TITLE_OUTCOME] },
      },
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({
        width,
        height: width === 1440 ? 1000 : 844,
      });
      await expect(
        page.getByRole("switch", { name: "Show snippets" }),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`reader-${width}.png`),
      });
      await page
        .getByRole("heading", { name: "Code review", exact: true })
        .evaluate((el) =>
          el.scrollIntoView({ block: "center", behavior: "instant" }),
        );
      await page.screenshot({
        path: testInfo.outputPath(`review-${width}.png`),
      });
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const plan = await revisitTitle(page, id);

    await expectNoSeriousAxeViolations(page, testInfo, "Saved outcome");

    // The standalone request context retains the owner cookie.
    expect(await readFor(request, E2E_OWNER_USER_ID, COMBINED)).toEqual(
      current,
    );
    expect(await readFor(request, E2E_OWNER_USER_ID, PLANS)).toEqual({
      plans: [],
    });

    await page.setViewportSize(PHONE);
    const review = await openMyReview(page);
    const item = review.getByRole("group", {
      name: TITLE_OUTCOME.title,
      exact: true,
    });
    await expect(
      item.getByRole("button", { name: TITLE_OUTCOME.title }),
    ).toBeVisible();
    await expect(
      item.getByRole("button", { name: "Revisit", pressed: true }),
    ).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("my-review-390.png") });
    await expectNoSeriousAxeViolations(page, testInfo, "Phone private plan");
    const enough = item.getByRole("button", { name: "Enough for now" });
    await item.getByRole("button", { name: "More plan actions" }).click();
    const changed = await writePlan(
      page.getByRole("menuitem", { name: "Enough for now" }),
      HttpMethods.PUT,
    );
    expect(await changed.json()).toMatchObject({
      plan: { id: plan.id, choice: "enough-for-now", original: plan.original },
    });
    await expect(enough).toBeVisible();

    await disableCombinedDisplay(page.request);
    await openMyReview(page);
    await checkDisabledDisplay(page);
    const unplaced = review.getByRole("group", {
      name: plan.original.target.id,
      exact: true,
    });
    await expect(unplaced.getByText(/No verified match/)).toBeVisible();
    await unplaced.getByRole("button", { name: "Enough for now" }).click();
    await writePlan(
      page.getByRole("menuitem", { name: "Clear plan" }),
      HttpMethods.DELETE,
    );
    await expect(unplaced).toHaveCount(0);
    expect(await readFor(page.request, viewer, PLANS)).toEqual({ plans: [] });
  } finally {
    removeSavedCombined(id);
  }
});

for (const width of [320, 390, 1440]) {
  test(`Combined keeps the ordinary brief usable during generation at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page
      .context()
      .addCookies(buildStorageState(E2E_OPERATOR.cookie).cookies);
    const quoteId = "d".repeat(64);
    let requests = 0;
    let estimates = 0;
    let failed = false;
    const attempt = {
      id: "4",
      state: "dispatching",
      startedAt: new Date().toISOString(),
      elapsedMs: 3000,
    };
    await page.route(
      (url) => url.pathname.startsWith(COMBINED),
      async (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        if (pathname === COMBINED) {
          return route.fulfill({
            json: { state: "ordinary-only", enabled: true, canRequest: true },
          });
        }
        if (pathname === COMBINED + "/estimate") {
          estimates++;
          return route.fulfill({
            json: {
              available: true,
              quoteId,
              expiresAt: "2099-12-20T12:00:00.000Z",
              route: {
                provider: "claude-code",
                model: "claude-opus-5-5",
                effort: "medium",
              },
              inputTokens: 12700,
              maxOutputTokens: 8192,
            },
          });
        }
        if (request.method() === HttpMethods.POST) {
          expect(pathname).toBe(COMBINED + "/requests");
          expect(request.postDataJSON()).toEqual({ quoteId });
          requests++;
        }
        const status = failed
          ? { ...attempt, state: "failed", reason: "validation" }
          : attempt;
        return route.fulfill({ json: status });
      },
    );
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const review = page
      .getByRole("banner")
      .getByRole("button", { name: "My review" });
    await expect(review).toBeVisible();
    await expect(page.getByRole("main").getByText("Private plans")).toHaveCount(
      0,
    );
    // Refetch the server-prefetched policy through the browser route.
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    const estimate = page.getByRole("button", {
      name: "Check cost and limits",
    });
    await expect(estimate).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`offer-${width}.png`) });
    expect(estimates).toBe(0);
    await estimate.click();
    const submit = page.getByRole("button", { name: "Request explanation" });
    await expect(submit).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`quote-${width}.png`) });
    expect(requests).toBe(0);
    await submit.click();
    const mark = page.getByTestId("explanation-progress");
    await expect(mark).toBeVisible();
    await expect(page.getByText(/Generating explanation/)).toBeVisible();
    await expect(page.getByTestId("masthead")).toBeVisible();
    expect(
      await mark.evaluate(
        (node) => node.getAnimations({ subtree: true }).length,
      ),
    ).toBeGreaterThan(0);
    await page.screenshot({
      path: testInfo.outputPath(`progress-${width}.png`),
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await review.click();
    const dialog = page.getByRole("dialog", { name: "My review" });
    await expect(
      dialog.getByRole("button", { name: "New question" }),
    ).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(
      dialog.getByRole("button", { name: "New question" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(review).toBeFocused();
    failed = true;
    const recovery = page.getByRole("button", {
      name: "Review cost and limits",
    });
    await expect(recovery).toBeVisible();
    await expect(mark).toHaveCount(0);
    await expect(review).toBeFocused();
    await expect(page.getByTestId("masthead-folds")).not.toContainText(
      "Unattributed remainder",
    );
    const panel = page.getByRole("region", { name: "High-level explanation" });
    const overview = page.getByTestId("masthead");
    const left = (element: Locator) =>
      element.evaluate((node) => node.getBoundingClientRect().left);
    expect(await left(panel)).toBeCloseTo(await left(overview), 0);
    await recovery.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`recovery-${width}.png`),
    });
    await expectNoSeriousAxeViolations(page, testInfo, "Explanation recovery", {
      include: "[data-failed=true]",
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    expect(estimates).toBe(1);
    await recovery.click();
    await expect(submit).toBeVisible();
    expect(estimates).toBe(2);
    expect(requests).toBe(1);
  });
}
