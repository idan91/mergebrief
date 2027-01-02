import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { ExplanationModes } from "brief-core/explanation-policy";
import { EXPECTED_VIEWER_HEADER } from "contract";
import { HttpMethods, HttpStatuses, type HttpMethod } from "types/http";
import { explanationSavedSchema } from "../../src/features/settings/schemas";
import { setSavedItemSchema } from "../../src/features/review/session/saved-items/schemas";
import {
  FIXTURE_BASE_SHA,
  FIXTURE_PR_PATH,
  FIXTURE_REV2_HEAD,
  FIXTURE_ROUTE_REV2,
} from "../fixtures/ids";
import {
  ANSWER,
  buildCurrentView,
  TITLE_OUTCOME,
  TITLE_TERM,
} from "../fixtures/saved-explanation";
import {
  E2E_BASE_URL,
  E2E_OPERATOR,
  E2E_OWNER_USER_ID,
  buildStorageState,
} from "../harness/env";
import {
  seedSavedExplanation,
  removeSavedExplanation,
} from "../harness/saved-explanation";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { collectPageFaults } from "../support/console";
import {
  gotoSettledBrief,
  storePhoneCodeShown,
  waitForShortcutsBound,
} from "../support/page";

const PHONE = { width: 390, height: 844 };
const SPAN = { base: FIXTURE_BASE_SHA, head: FIXTURE_REV2_HEAD };
const EXPLANATION = `/api${FIXTURE_PR_PATH}/explanation`;
const SAVED_ITEMS = `/api${FIXTURE_PR_PATH}/session/saved-items`;
/** Enough loads for a race between the read and the HTML to show. */
const HYDRATION_LOADS = 8;
const NOTE = "Ask about the long titles";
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

async function writeSavedItem(button: Locator, method: HttpMethod) {
  const reply = button.page().waitForResponse((response) => {
    const { pathname } = new URL(response.url());
    const matches =
      response.request().method() === method &&
      pathname.startsWith(`${SAVED_ITEMS}/`);
    return matches;
  });
  await button.click();
  const response = await reply;
  expect(response.status()).toBe(HttpStatuses.OK);
  return response;
}

/** The header's button, which shows only while something is saved. */
function getListButton(page: Page) {
  return page.getByRole("button", { name: /^Saved for later, \d/ });
}

async function openSavedList(page: Page) {
  await page.reload();
  await waitForShortcutsBound(page);
  await getListButton(page).click();
  const list = page.getByRole("dialog", { name: "Saved for later" });
  await expect(list.getByText("Only you can see this.")).toBeVisible();
  return list;
}

async function turnExplanationsOff(request: APIRequestContext) {
  const path = "/api/instance-settings/explanation-policy";
  const reading = await request.get(path);
  await expect(reading).toBeOK();
  const { revision, value } = explanationSavedSchema.parse(
    await reading.json(),
  );
  const saved = await request.put(path, {
    headers: { origin: E2E_BASE_URL },
    data: {
      readRevision: revision,
      value: { ...value, mode: ExplanationModes.OFF },
    },
  });
  await expect(saved).toBeOK();
}

async function checkExplanationsOff(page: Page) {
  const viewer = E2E_OPERATOR.userId;
  expect(await readFor(page.request, viewer, EXPLANATION)).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
    offForInstance: true,
  });
  const retained = await readFor(page.request, viewer, SAVED_ITEMS);
  expect(retained).toMatchObject({ items: [{ wording: NOTE }] });
  const body = JSON.stringify(retained);
  expect(body).not.toContain(TITLE_OUTCOME.title);
  expect(body).not.toContain(TITLE_OUTCOME.explanation);
  await expect(
    page.getByText(TITLE_OUTCOME.title, { exact: true }),
  ).toHaveCount(0);
}

async function saveTitle(page: Page, id: string) {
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

  const smaller = page
    .getByRole("region", { name: "Smaller changes" })
    .getByRole("button", { name: "Title class" });
  await smaller.click();
  await expect(addition).toBeInViewport();
  await page.goBack();
  await expect(smaller).toBeFocused();

  const created = await writeSavedItem(
    article.getByRole("button", { name: "Save for later" }),
    HttpMethods.PUT,
  );
  const target = { kind: "outcome", id: `${id}:${TITLE_OUTCOME.id}` };
  const creation: unknown = created.request().postDataJSON();
  expect(creation).toEqual({ target });
  const { item } = setSavedItemSchema.parse(await created.json());
  expect(item).toMatchObject({
    original: {
      target,
      revision: { baseSha: SPAN.base, headSha: SPAN.head, headIndex: 2 },
      evidence: [expect.stringContaining(TITLE_OUTCOME.first.path)],
    },
  });
  await expect(article.getByRole("button", { name: "Saved" })).toBeVisible();

  return item;
}

test("a reviewer saves a change for later from a current explanation", async ({
  page,
  request,
}, testInfo) => {
  const id = seedSavedExplanation();
  try {
    const viewer = E2E_OPERATOR.userId;
    const state = buildStorageState(E2E_OPERATOR.cookie);
    await page.context().addCookies(state.cookies);
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const current = await readFor(page.request, viewer, EXPLANATION);
    expect(current).toMatchObject({
      state: "current",
      result: {
        id,
        current: true,
        baseSha: SPAN.base,
        headSha: SPAN.head,
        answer: ANSWER,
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
      // A smooth scroll would still be running at the next click.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.getByRole("button", { name: "Go to it" }).click();
      const checked = page.getByRole("heading", { name: TITLE_OUTCOME.title });
      await expect(checked).toBeFocused();
      await expect(checked).toBeInViewport();
      const meaning = page
        .locator("[data-callout]")
        .filter({ hasText: TITLE_TERM.meaning });
      await page.getByRole("button", { name: TITLE_TERM.term }).click();
      await expect(meaning).toHaveCSS("opacity", "1");
      await page.screenshot({
        path: testInfo.outputPath(`term-${width}.png`),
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
    const listButton = getListButton(page);
    await expect(listButton).toHaveCount(0);
    const item = await saveTitle(page, id);
    await expect(listButton).toBeVisible();

    await expectNoSeriousAxeViolations(page, testInfo, "Saved outcome");
    const panel = page.getByRole("dialog", { name: "Saved for later" });
    await panel.getByRole("textbox", { name: "Note (optional)" }).fill(NOTE);
    const noted = await writeSavedItem(
      panel.getByRole("button", { name: "Done" }),
      HttpMethods.PUT,
    );
    expect(await noted.json()).toMatchObject({
      item: { id: item.id, wording: NOTE, original: item.original },
    });
    await expect(panel).toHaveCount(0);

    // The standalone request context retains the owner cookie.
    expect(await readFor(request, E2E_OWNER_USER_ID, EXPLANATION)).toEqual(
      current,
    );
    expect(await readFor(request, E2E_OWNER_USER_ID, SAVED_ITEMS)).toEqual({
      items: [],
    });

    await page.setViewportSize(PHONE);
    const list = await openSavedList(page);
    await expect(
      list.getByRole("button", { name: TITLE_OUTCOME.title, exact: true }),
    ).toBeVisible();
    await expect(list.getByText(NOTE)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("saved-list-390.png") });
    await expectNoSeriousAxeViolations(page, testInfo, "Phone saved list");

    await turnExplanationsOff(page.request);
    await openSavedList(page);
    await checkExplanationsOff(page);
    await expect(
      list.getByText("Part of an explanation that isn’t shown here"),
    ).toBeVisible();
    await expect(list.getByText(NOTE)).toBeVisible();
    await writeSavedItem(
      list.getByRole("button", { name: `Remove “${NOTE}”` }),
      HttpMethods.DELETE,
    );
    await expect(list).toHaveCount(0);
    expect(await readFor(page.request, viewer, SAVED_ITEMS)).toEqual({
      items: [],
    });
    await expect(listButton).toHaveCount(0);
    await expect(page.locator("#main-content")).toBeFocused();
  } finally {
    removeSavedExplanation(id);
  }
});

test("the submit reminder opens the saved list and keeps it open", async ({
  page,
}, testInfo) => {
  const id = seedSavedExplanation();
  try {
    await page
      .context()
      .addCookies(buildStorageState(E2E_OPERATOR.cookie).cookies);
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    await page
      .getByRole("button", { name: "Save for later", exact: true })
      .first()
      .click();
    const panel = page.getByRole("dialog", { name: "Saved for later" });
    await panel.getByRole("button", { name: "Done" }).click();
    await expect(panel).toHaveCount(0);

    await page.getByRole("button", { name: "Submit", exact: true }).click();
    const submit = page.getByRole("dialog", { name: /submit/i });
    await submit.getByRole("button", { name: "Continue", exact: true }).click();
    await submit.getByRole("button", { name: "Show list" }).click();
    await expect(submit).toHaveCount(0);
    const remove = panel.getByRole("button", { name: /^Remove “/ });
    await expect(remove).toHaveCount(1);
    await expect(panel).toBeInViewport();
    await expect
      .poll(() =>
        panel.evaluate((node) => node.contains(document.activeElement)),
      )
      .toBe(true);
    await expectNoSeriousAxeViolations(page, testInfo, "Saved list");

    await remove.click();
    await expect(panel).toHaveCount(0);
  } finally {
    removeSavedExplanation(id);
  }
});

test("a saved explanation opens without a hydration error", async ({
  page,
}) => {
  test.slow();
  const id = seedSavedExplanation();
  try {
    const { cookies } = buildStorageState(E2E_OPERATOR.cookie);
    await page.context().addCookies(cookies);
    const faults = collectPageFaults(page);
    for (let load = 0; load < HYDRATION_LOADS; load += 1) {
      await page.goto(FIXTURE_ROUTE_REV2);
      await waitForShortcutsBound(page);
      await expect(
        page.getByRole("switch", { name: "Show snippets" }),
      ).toBeVisible();
    }
    expect(faults).toEqual([]);
  } finally {
    removeSavedExplanation(id);
  }
});

for (const width of [320, 390, 1440]) {
  test(`one click explains the pull request while review goes on at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page
      .context()
      .addCookies(buildStorageState(E2E_OPERATOR.cookie).cookies);
    await storePhoneCodeShown(page);
    const quoteId = "d".repeat(64);
    const calls: string[] = [];
    let ended: Record<string, string> = {};
    let view: object = {
      state: "ordinary-only",
      enabled: true,
      canRequest: true,
    };
    const attempt = {
      id: "4",
      state: "dispatching",
      startedAt: new Date().toISOString(),
      elapsedMs: 3000,
    };
    await page.route(
      (url) => url.pathname.startsWith(EXPLANATION),
      async (route) => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        if (pathname === EXPLANATION) {
          return route.fulfill({ json: view });
        }
        if (pathname === EXPLANATION + "/estimate") {
          calls.push("estimate");
          return route.fulfill({
            json: {
              available: true,
              quoteId,
              expiresAt: "2099-12-20T12:00:00.000Z",
              inputTokens: 12700,
              maxOutputTokens: 8192,
            },
          });
        }
        if (request.method() === HttpMethods.POST) {
          expect(pathname).toBe(EXPLANATION + "/requests");
          expect(request.postDataJSON()).toEqual({ quoteId });
          calls.push("request");
        }
        return route.fulfill({ json: { ...attempt, ...ended } });
      },
    );
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    // Refetch the server-prefetched view through the browser route.
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    const panel = page.getByRole("region", { name: "High-level explanation" });
    const explain = panel.getByRole("button", {
      name: "Explain this pull request",
    });
    await expect(explain).toBeVisible();
    const readBox = () =>
      panel.evaluate((node) => {
        const { left, height } = node.getBoundingClientRect();
        return { left, height };
      });
    const offered = await readBox();
    const overview = await page
      .getByTestId("masthead")
      .evaluate((node) => node.getBoundingClientRect().left);
    expect(offered.left).toBeCloseTo(overview, 0);
    expect(calls).toEqual([]);

    await explain.dblclick();
    const mark = page.getByTestId("explanation-progress");
    await expect(mark).toBeVisible();
    await expect(panel.getByText("Writing the explanation…")).toBeVisible();
    await expect(panel).toBeFocused();
    await expect(page.getByTestId("masthead")).toBeVisible();
    await expect.poll(() => calls).toEqual(["estimate", "request"]);
    expect(
      await mark.evaluate(
        (node) => node.getAnimations({ subtree: true }).length,
      ),
    ).toBeGreaterThan(0);

    ended = { state: "failed", reason: "validation" };
    const retry = panel.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible();
    await expect(mark).toHaveCount(0);
    await expect(panel).toBeFocused();
    await expect(page.getByText("validation")).toHaveCount(0);
    await expectNoSeriousAxeViolations(page, testInfo, "Failed explanation", {
      include: "[data-phase=failed]",
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);

    ended = {};
    await retry.click();
    await expect(mark).toBeVisible();
    await expect
      .poll(() => calls)
      .toEqual(["estimate", "request", "estimate", "request"]);

    const code = page.locator('[data-line-kind="add"]').first();
    await code.evaluate((node) =>
      node.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    const readTop = () =>
      code.evaluate((node) => node.getBoundingClientRect().top);
    await expect.poll(() => page.evaluate(() => window.scrollY)).not.toBe(0);
    const read = await readTop();
    view = buildCurrentView(attempt.startedAt);
    ended = { state: "completed" };
    await expect(
      page.getByRole("switch", { name: "Show snippets" }),
    ).toBeAttached();
    await expect(panel.getByRole("button", { name: /Explain/ })).toHaveCount(0);
    const moved = Math.abs((await readTop()) - read);
    expect(moved).toBeLessThan(2);
  });
}
