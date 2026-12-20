import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { HttpStatuses } from "types/http";
import { ReviewOutcomes } from "types/reviews";

import { FIXTURE_BASE_SHA } from "../fixtures/ids";
import { E2E_VIEWER_LOGIN, REVIEW_PULL, REVIEW_REPO } from "../fixtures/inbox";
import {
  buildStorageState,
  E2E_BASE_URL,
  REVIEW_WRITES_PATH,
  E2E_OPERATOR,
  E2E_SEED_LATEST_HEAD,
} from "../harness/env";
import { expectNoSeriousAxeViolations } from "./axe";
import { gotoSettledBrief } from "./page";

const PULL = `/repos/${REVIEW_REPO.id}/pulls/${REVIEW_PULL.prNumber}`;
const REVIEWED = `${PULL}?rev=1`;
const HISTORY = "Reviews shared through MergeBrief";

interface ExpectedReview {
  id: number;
  label: string;
  event: string;
  comment: string;
  body: string;
}

const WITHOUT_COUNTS: ExpectedReview = {
  id: 91001,
  label: "Request changes",
  event: "REQUEST_CHANGES",
  comment: "Keep the batch paused after retry.",
  body: "Keep the batch paused after retry.\n\n---\n\nSubmitted with MergeBrief",
};
const WITH_COUNTS: ExpectedReview = {
  id: 91002,
  label: "Comment",
  event: "COMMENT",
  comment: "Please cover the retry in a test.",
  body: "Please cover the retry in a test.\n\n---\n\nSubmitted with MergeBrief: 0/1 chunks read · 0 flags addressed · 0 dismissed · 0 open · 0 comments",
};
const PRIVATE_WORDS = "An abandoned preview must stay private.";

function expectReviewWrites(...reviews: ExpectedReview[]) {
  const captured = readFileSync(REVIEW_WRITES_PATH, "utf8");
  const writes: unknown = JSON.parse(captured);
  const expected = reviews.flatMap(({ id, event, body }) => [
    { commit_id: E2E_SEED_LATEST_HEAD },
    { input: { pullRequestReviewId: `review-${id}`, event, body } },
  ]);
  expect(writes).toEqual(expected);
}

async function expectPublication(container: Locator, review: ExpectedReview) {
  await expect(
    container.getByText(`@${E2E_OPERATOR.login} · ${review.label}`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    container.getByText(E2E_SEED_LATEST_HEAD, { exact: true }),
  ).toBeVisible();
  const body = container.getByText(review.comment);
  await expect(body).toBeVisible();
  expect(await body.textContent()).toBe(review.body);
}

async function openVerdict(page: Page) {
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const consent = dialog.getByRole("checkbox", {
    name: "Include Receipt on GitHub",
  });
  await expect(consent).not.toBeChecked();
  return dialog;
}

async function previewReview(dialog: Locator, review: ExpectedReview) {
  await dialog.getByText(review.label, { exact: true }).click();
  await dialog
    .getByRole("textbox", { name: "Review comment" })
    .fill(review.comment);
  await dialog.getByRole("button", { name: "Preview review" }).click();
  await expect(
    dialog.getByRole("heading", { name: "GitHub review preview" }),
  ).toBeFocused();
  await expectPublication(dialog, review);
}

async function confirmReview(dialog: Locator) {
  await dialog.getByRole("button", { name: "Submit review" }).click();
  await expect(dialog).toBeHidden();
}

async function openHistory(page: Page) {
  for (const name of ["Conversation", HISTORY]) {
    const toggle = page.getByRole("button", { name, exact: true });
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
    }
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
}

export async function expectHistoryAfterPush(page: Page): Promise<void> {
  execFileSync("pnpm", ["exec", "tsx", "e2e/harness/seed.ts", "--push-review"]);
  await gotoSettledBrief(page, PULL);
  await expect(
    page.getByRole("button", { name: `Account menu for ${E2E_VIEWER_LOGIN}` }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("banner")
      .getByRole("link", { name: new RegExp(`^${E2E_VIEWER_LOGIN} `) }),
  ).toBeVisible();
  await openHistory(page);
  await expect(
    page.getByText("No shared reviews for this revision."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.getByRole("tab", { name: "Revisions" }).click();
  await page.getByRole("button", { name: /^Revision 1\b/ }).click();
  await expect(page).toHaveURL(/[?&]rev=1(?:&|$)/);
  await expect(page.getByText("Viewing revision 1 of 2.")).toBeAttached();
  await openHistory(page);
  await expect(
    page.getByRole("link", { name: /^GitHub review #/ }),
  ).toHaveCount(2);
  for (const review of [WITHOUT_COUNTS, WITH_COUNTS]) {
    const link = page.getByRole("link", {
      name: `GitHub review #${review.id}`,
    });
    await expect(link).toHaveAttribute(
      "href",
      `https://github.com/${REVIEW_REPO.slug}/pull/${REVIEW_PULL.prNumber}#pullrequestreview-${review.id}`,
    );
    await expectPublication(
      page.getByRole("article").filter({ has: link }),
      review,
    );
  }
  await expect(page.getByText(/No conversation yet/)).toBeVisible();
  await expect(page.getByText(PRIVATE_WORDS)).toHaveCount(0);
  expectReviewWrites(WITHOUT_COUNTS, WITH_COUNTS);
}

export async function submitReviews(
  page: Page,
  testInfo: TestInfo,
): Promise<void> {
  const reviewer = buildStorageState(E2E_OPERATOR.cookie);
  await page.context().addCookies(reviewer.cookies);
  await gotoSettledBrief(page, REVIEWED);
  const legacy = await page.request.post(`/api${PULL}/review`, {
    params: { base: FIXTURE_BASE_SHA, head: E2E_SEED_LATEST_HEAD },
    headers: { origin: E2E_BASE_URL },
    data: { outcome: ReviewOutcomes.COMMENT, body: "Without a preview" },
  });
  expect(legacy.status()).toBe(HttpStatuses.CONFLICT);
  expectReviewWrites();

  const first = await openVerdict(page);
  await previewReview(first, WITHOUT_COUNTS);
  expectReviewWrites();
  await page.mouse.move(0, 0);
  await expectNoSeriousAxeViolations(page, testInfo, "submit-modal-preview", {
    include: '[role="dialog"]',
  });
  await confirmReview(first);
  expectReviewWrites(WITHOUT_COUNTS);

  const second = await openVerdict(page);
  await second.getByRole("button", { name: "Preview receipt" }).click();
  await expect(second.getByText("0/1", { exact: true })).toBeVisible();
  await second.getByRole("button", { name: "Back", exact: true }).click();
  await second.getByRole("checkbox").press("Space");
  await previewReview(second, WITH_COUNTS);
  expectReviewWrites(WITHOUT_COUNTS);
  await confirmReview(second);
  expectReviewWrites(WITHOUT_COUNTS, WITH_COUNTS);

  const third = await openVerdict(page);
  await third
    .getByRole("textbox", { name: "Review comment" })
    .fill(PRIVATE_WORDS);
  await third.getByRole("button", { name: "Preview review" }).click();
  await expect(third.getByText(PRIVATE_WORDS)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(third).toBeHidden();
  expectReviewWrites(WITHOUT_COUNTS, WITH_COUNTS);
}
