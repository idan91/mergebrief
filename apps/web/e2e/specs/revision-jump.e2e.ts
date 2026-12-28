// An outdated thread's Jump to revision: it switches to the revision the
// thread was anchored on and lands on the thread's row in the Conversation
// section. The GitHub stub serves the two outdated threads on the fixture PR.
import { expect, type Page, test } from "@playwright/test";
import type {
  RevisionNarrative,
  RevisionNarrativeSkipped,
} from "brief-core/types";

import {
  FIXTURE_BRIEFED_ANCHOR_THREAD_ID,
  FIXTURE_PR_PATH,
  FIXTURE_REV1_HEAD,
  FIXTURE_ROUTE_REV1,
  FIXTURE_ROUTE_REV2,
  FIXTURE_UNBRIEFED_ANCHOR_THREAD_ID,
  FIXTURE_UNBRIEFED_SHA,
} from "../fixtures/ids";
import { gotoSettledBrief, waitForSettledDiffs } from "../support/page";

const SHORT_SHA = 7;
const REV1_GROUP_TITLE =
  "Add J/K/Z/? keyboard navigation and CSS-only focus mode to the brief screen";
const LANDING_TIMEOUT_MS = 15_000;

function getSectionRow(page: Page, threadId: number) {
  return page.locator(
    `[data-conversation-section-thread="${String(threadId)}"]`,
  );
}

function getJumpButton(page: Page, sha: string) {
  return page.getByRole("button", {
    name: `Jump to revision ${sha.slice(0, SHORT_SHA)}`,
  });
}

async function expandRow(page: Page, threadId: number): Promise<void> {
  const rowButton = getSectionRow(page, threadId)
    .getByTestId("thread-row")
    .first();
  await rowButton.click();
  await expect(rowButton).toHaveAttribute("aria-expanded", "true");
}

async function expandThread(page: Page, threadId: number): Promise<void> {
  await page.locator("#conversation-heading").click();
  await expandRow(page, threadId);
}

async function expectLandedOn(page: Page, threadId: number): Promise<void> {
  const row = getSectionRow(page, threadId);
  await expect(row).toBeInViewport({ timeout: LANDING_TIMEOUT_MS });
  await expect(row.getByTestId("thread-row").first()).toBeFocused({
    timeout: LANDING_TIMEOUT_MS,
  });
}

function isRev1BriefRead(url: string): boolean {
  const parsed = new URL(url);
  const isBriefRead = parsed.pathname.endsWith("/pulls/1/brief");
  const isRev1Read = isBriefRead && parsed.search.includes(FIXTURE_REV1_HEAD);
  return isRev1Read;
}

test("jump switches to the anchor revision and lands on the thread row", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV1);
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.getByRole("tab", { name: "Revisions" }).click();
  await page.getByRole("button", { name: /^Revision 2\b/ }).click();
  // The repo route encodes the revision as `rev`, not in the path or a head.
  await expect(page).toHaveURL(/[?&]rev=2(?:&|$)/);
  await expect(page).not.toHaveURL(/head=/);

  await expandThread(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID);
  await getJumpButton(page, FIXTURE_REV1_HEAD).click();

  await expect(page).toHaveURL(/[?&]rev=1(?:&|$)/);
  const threadParam = String(FIXTURE_BRIEFED_ANCHOR_THREAD_ID);
  await expect(page).toHaveURL(new RegExp(`[?&]thread=${threadParam}(?:&|$)`));
  await expectLandedOn(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID);
  await expect(
    page.getByRole("heading", { name: REV1_GROUP_TITLE }),
  ).toBeVisible();
});

test("a jump lands on an uncached revision, and a second one lands again", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await expandThread(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID);

  await test.step("an anchor never briefed keeps the button disabled with its reason", async () => {
    await expandRow(page, FIXTURE_UNBRIEFED_ANCHOR_THREAD_ID);
    const button = getJumpButton(page, FIXTURE_UNBRIEFED_SHA);
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleDescription(
      "This revision was never briefed. Open it on GitHub.",
    );
  });

  // The first jump lands although the target revision is not cached yet.
  const rev1Read = page.waitForResponse((response) =>
    isRev1BriefRead(response.url()),
  );
  await getJumpButton(page, FIXTURE_REV1_HEAD).click();
  await rev1Read;
  await expect(page).toHaveURL(/[?&]rev=1(?:&|$)/);
  await expectLandedOn(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID);

  await page.evaluate(() => {
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "instant",
    });
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await expect(
    getSectionRow(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID),
  ).not.toBeInViewport();
  // A DOM click: Playwright's own click scrolls the button into view first,
  // which would land the row without the app doing anything.
  await getJumpButton(page, FIXTURE_REV1_HEAD).evaluate((button) => {
    if (button instanceof HTMLElement) {
      button.click();
    }
  });

  await expectLandedOn(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID);
});

const COMPARED_SPLIT = `${FIXTURE_ROUTE_REV2}&view=full&compare=previous-brief&diff=split`;

const MINIMUM_TARGET_PX = 24;
const MAX_CALLOUT_GAP_PX = 20;

test("keyboard scrolling reaches the end of a short revision preview", async ({
  page,
}) => {
  // The pinned title changes how much room the preview gets above the marker.
  await page.route(`**/api${FIXTURE_PR_PATH}/narrative?*`, async (route) => {
    const response = await route.fetch();
    const narrative: RevisionNarrative = await response.json();
    const chunks = narrative.chunks.map((chunk) => ({
      ...chunk,
      summary: `${chunk.summary} The lookup also exposes individual flags alongside the grouped results so a reviewer can reopen each flag from a line or group.`,
    }));
    await route.fulfill({ response, json: { ...narrative, chunks } });
  });
  await page.setViewportSize({ width: 667, height: 320 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoSettledBrief(
    page,
    `${FIXTURE_ROUTE_REV2}&view=full&compare=previous-brief`,
  );
  // Bring the group with a long generated summary into the virtualized list.
  await page
    .locator("#g4-section-card")
    .evaluate((group) => group.scrollIntoView());
  await waitForSettledDiffs(page);
  const marker = page.getByRole("button", {
    name: /New this revision.*New line 37$/,
  });
  await marker.evaluate((element) =>
    element.scrollIntoView({ block: "center" }),
  );
  await waitForSettledDiffs(page);
  await marker.hover({ trial: true });
  await marker.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(marker).toBeFocused();
  const preview = page.getByRole("tooltip").getByTestId("callout-content");
  await expect(preview).toContainText("Adds a flagsById lookup Map");
  const end = await preview.evaluate(
    (element) => element.scrollHeight - element.clientHeight,
  );
  expect(end).toBeGreaterThan(0);
  await marker.press("ArrowDown");
  await expect
    .poll(() => preview.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  await marker.press("ArrowUp");
  await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBe(0);
  await marker.press("PageDown");
  await expect
    .poll(() => preview.evaluate((element) => element.scrollTop))
    .toBe(end);
  await expect(marker).toBeFocused();
  await marker.press("PageUp");
  await expect
    .poll(() => preview.evaluate((element) => element.scrollTop))
    .toBe(0);
});

test.describe("revision callouts", () => {
  test.use({ hasTouch: true, contextOptions: { reducedMotion: "reduce" } });

  test("a skipped summary keeps the jump and omits the line preview", async ({
    page,
  }) => {
    await page.route(`**/api${FIXTURE_PR_PATH}/narrative?*`, async (route) => {
      const response = await route.fetch();
      const {
        pr,
        prevHeadSha,
        headSha,
        prevIndex,
        headIndex,
      }: RevisionNarrative = await response.json();
      const skipped: RevisionNarrativeSkipped = {
        artifactKind: "revisionNarrativeSkipped",
        pr,
        prevHeadSha,
        headSha,
        prevIndex,
        headIndex,
        skipped: "span too large",
      };
      await route.fulfill({ response, json: skipped });
    });
    await gotoSettledBrief(page, COMPARED_SPLIT);
    const marker = page.locator("#c4 [data-jump-target]").first();
    await marker.evaluate((element) =>
      element.scrollIntoView({ block: "center" }),
    );
    await waitForSettledDiffs(page);
    await marker.hover({ trial: true });
    await marker.focus();
    const tip = page.getByRole("tooltip");
    await expect(tip).toHaveAttribute("data-compact", "");
    await expect(tip).toContainText("New this revision");
    await expect(tip).toContainText(
      "This revision was too large to summarize.",
    );
    await expect(tip.locator("code")).toHaveCount(0);
    await expect(marker).toHaveAccessibleDescription(/too large to summarize/);
    await page.keyboard.press("Escape");
    await expect(tip).toBeHidden();
    await expect(marker).toBeFocused();
  });

  test("both split gutters expose the paired revision change", async ({
    page,
  }) => {
    await gotoSettledBrief(page, COMPARED_SPLIT);
    const row = page.locator(
      '#c4 tr:has([data-line-old="360"]):has([data-line-new="539"])',
    );
    const buttons = row.locator("[data-gutter]").getByRole("button");
    await expect(buttons).toHaveCount(2);
    // The first scroll mounts offscreen groups. Their measured heights
    // can move this row, and any scroll dismisses a revision preview.
    await row.evaluate((target) =>
      target.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await waitForSettledDiffs(page);
    const preview = page.getByRole("tooltip");
    const sides = [
      { trigger: buttons.first(), location: "Old line 360" },
      { trigger: buttons.last(), location: "New line 539" },
    ];
    for (const { trigger, location } of sides) {
      await trigger.hover({ trial: true });
      await trigger.hover();
      await expect(preview).toContainText(location);
      await expect(preview).toBeInViewport({ ratio: 1 });
      const anchor = await trigger.boundingBox();
      const panel = await preview.boundingBox();
      if (!anchor || !panel) {
        throw new Error("Expected the revision trigger and its preview");
      }
      expect(anchor.width).toBeGreaterThanOrEqual(MINIMUM_TARGET_PX);
      expect(anchor.height).toBeGreaterThanOrEqual(MINIMUM_TARGET_PX);
      // The preview flips above its trigger when there is less room below.
      const gap =
        panel.y < anchor.y
          ? anchor.y - panel.y - panel.height
          : panel.y - anchor.y - anchor.height;
      expect(panel.x).toBeCloseTo(anchor.x, 0);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(MAX_CALLOUT_GAP_PX);
      await page.mouse.move(0, 0);
      await expect(preview).toBeHidden();
      await trigger.focus();
      await expect(preview).toContainText(location);
      await page.keyboard.press("Escape");
      await expect(preview).toBeHidden();
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(preview).toContainText(location);
      await page.keyboard.press("Escape");
      await trigger.tap();
      await expect(preview).toContainText(location);
      await page.keyboard.press("Escape");
    }
  });

  test("a deletion has two previews in split, one in unified and none in Off", async ({
    page,
  }) => {
    await gotoSettledBrief(page, COMPARED_SPLIT);
    const chunk = page.locator("#c2");
    const triggers = chunk.locator("[data-gutter]").getByRole("button");
    await expect(triggers).toHaveCount(2);
    await triggers.last().tap();
    const preview = page.getByRole("tooltip");
    await expect(triggers.last()).toHaveAccessibleName(/Old line 481/);
    await expect(preview).toContainText("Removed this revision");
    await expect(preview).toContainText(
      "Front-door accessibility and brand metadata fixes",
    );
    await expect(preview.locator("code")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("d");
    await expect(chunk.locator("table")).toHaveAttribute(
      "data-view",
      "unified",
    );
    await expect(triggers).toHaveCount(1);
    const off = page.getByRole("radio", { name: "Off", exact: true });
    await off.press("Space");
    await expect(off).toBeChecked();
    await expect(triggers).toHaveCount(0);
  });
});

test("a direct thread leaves incompatible Focus and Changes by replace", async ({
  page,
}) => {
  const id = FIXTURE_BRIEFED_ANCHOR_THREAD_ID;
  await page.goto(
    `${FIXTURE_ROUTE_REV2}&view=changes&compare=previous-brief&focus=true&l=c2&thread=${id}`,
  );
  await expectLandedOn(page, id);
  await expect(page).not.toHaveURL(/[?&](?:focus=true|l=|view=changes)/);
  await expect(page).toHaveURL(/compare=previous-brief/);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/repos\//);
});

test("Back from an earlier revision restores the thread jump button", async ({
  page,
}) => {
  await gotoSettledBrief(page, COMPARED_SPLIT);
  await expandThread(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID);
  const button = getJumpButton(page, FIXTURE_REV1_HEAD);
  await button.focus();
  const start = page.url();
  await button.press("Enter");
  await expectLandedOn(page, FIXTURE_BRIEFED_ANCHOR_THREAD_ID);
  await page.goBack();
  await expect(page).toHaveURL(start);
  await expect(button).toBeFocused();
  await expect(button).toBeInViewport();
});
