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
  const review = page.getByRole("region", { name: "My review" });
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

  const revisit = article.getByRole("button", { name: "Revisit" });
  const created = await writePlan(revisit, HttpMethods.PUT);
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
  await expect(revisit).toHaveAttribute("aria-pressed", "true");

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
