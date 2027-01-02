// The story surface's interactive affordances: disclosure and jump
// behaviours that only exist once the page is hydrated, and that jsdom cannot
// judge because they turn on layout and real focus.
import { expect, test, type Locator, type Page } from "@playwright/test";

import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import {
  EDGE_TOLERANCE_PX,
  getBottom,
  getMiddle,
  readBox,
} from "../support/geometry";
import { gotoSettledBrief, storePhoneCodeShown } from "../support/page";

test("chunk cards collapse and expand", async ({ page }) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);

  // `#c1` stays: chunk ids ARE the deep-link anchor contract. The toggle
  // rides its testid instead of DOM order.
  const card = page.locator("article#c1");
  const toggle = card.getByTestId("chunk-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(card.locator("[data-line-kind]").first()).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(card.locator("[data-line-kind]").first()).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(card.locator("[data-line-kind]").first()).toBeVisible();
});

test("the risk-attrs disclosure jumps to the carrying group", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);

  // Collapse the target BEFORE opening the rail disclosure (an outside
  // click would dismiss it): a risk-attr jump is wayfinding, and a
  // wayfinding landing respects the user's collapse. Clicking the toggle
  // scrolls c3 into view, so return to the top afterwards.
  const targetToggle = page.locator("article#c3").getByTestId("chunk-toggle");
  await targetToggle.click();
  await expect(targetToggle).toHaveAttribute("aria-expanded", "false");
  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  });

  const rail = page.getByRole("button", { name: /risk attributes/i });
  await expect(rail).toHaveAttribute("aria-expanded", "false");
  await rail.click();
  await expect(rail).toHaveAttribute("aria-expanded", "true");

  // `hot-path` is carried by exactly one chunk in the fixture (viewModel.ts,
  // the second change group's first chunk), so the jump target is
  // unambiguous: the group lands with that chunk at the top of the
  // viewport, which is a layout fact only a real browser can judge.
  const jump = page.getByRole("button", { name: /Hot path ×1/ });
  await expect(jump).toBeVisible();
  await expect(page.locator("article#c3")).not.toBeInViewport();

  await jump.click();

  await expect(page.locator("article#c3")).toBeInViewport();
  await expect(targetToggle).toHaveAttribute("aria-expanded", "false");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.getElementById("c3")?.getBoundingClientRect().top ??
          Number.NaN,
      ),
    )
    // Below the sticky stack (header ~97px + reading toolbar ~45px), with a
    // little slack; "at the top" now means under the pinned chrome.
    .toBeLessThan(160);
});

test("focus mode quiets the header and lands the chunk below the pill", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const readTopBar = () =>
    page.evaluate(() =>
      Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--top-bar-h",
        ),
      ),
    );
  const restingTopBar = await readTopBar();

  await page.keyboard.press("z");
  const pill = page.getByRole("group", { name: "Read-through", exact: true });
  await expect(pill).toBeVisible();
  await expect.poll(readTopBar).toBeLessThan(restingTopBar);

  const chunk = page.locator("main article[data-current]");
  await expect
    .poll(async () => {
      const pillBox = await pill.boundingBox();
      const chunkBox = await chunk.boundingBox();
      if (!pillBox || !chunkBox) {
        return -1;
      }
      return chunkBox.y - (pillBox.y + pillBox.height);
    })
    .toBeGreaterThanOrEqual(0);

  await test.step("the chunk footer steps on and keeps focus on its button", async () => {
    const footer = page.getByTestId("chunk-footer");
    const firstId = await chunk.getAttribute("id");

    await expect(
      footer.getByRole("button", { name: "Previous chunk" }),
    ).toHaveAttribute("aria-disabled", "true");
    const next = footer.getByRole("button", { name: /^Next/ });
    await next.focus();
    await page.keyboard.press("Enter");

    await expect(chunk).not.toHaveAttribute("id", firstId ?? "");
    await expect(next).toBeFocused();
  });
});

test("focus mode and its chunk survive a reload through the URL", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.keyboard.press("z");
  await page.keyboard.press("j");
  const current = page.locator("main article[data-current]");
  await expect(page).toHaveURL(/focus=true/);
  const chunkId = await current.getAttribute("id");
  await expect(page).toHaveURL(new RegExp(`l=${chunkId ?? ""}`));

  await page.reload();
  await expect(
    page.getByRole("group", { name: "Read-through", exact: true }),
  ).toBeVisible();
  await expect(current).toHaveAttribute("id", chunkId ?? "");
});

test("the focus panel hides for a group and returns on the next", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.keyboard.press("z");
  const panel = page.getByTestId("focus-panel");
  await expect(panel).toHaveAttribute("data-state", "open");

  await page.keyboard.press("s");
  await expect(panel).toHaveAttribute("data-state", "closed");

  await test.step("S from the panel's tab reopens it with focus on the heading", async () => {
    await page.getByTestId("focus-panel-tab").focus();
    await page.keyboard.press("s");

    await expect(panel).toHaveAttribute("data-state", "open");
    await expect(panel.getByRole("heading", { level: 2 })).toBeFocused();

    await page.keyboard.press("s");
    await expect(panel).toHaveAttribute("data-state", "closed");
  });

  await page.keyboard.press("j");
  await expect(page.locator("main article[data-current]")).toHaveId("c2");
  await expect(panel).toHaveAttribute("data-state", "closed");

  await page.keyboard.press("Shift+J");
  await expect(panel).toHaveAttribute("data-state", "open");

  await page.keyboard.press("Escape");
  await expect(panel).toHaveAttribute("data-state", "closed");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("focus-indicator")).toHaveCount(0);
});

test("the chunk strip follows the scroll and lands its jumps under the stack", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const strip = page
    .getByRole("toolbar", { name: "Chunks in this group" })
    .first();
  const marks = strip.getByRole("button");

  // The scroll-spy reads the chunk crossing the landing line under the
  // pinned stack, so park c2 across it.
  await page.evaluate(() => {
    const target = document.getElementById("c2");
    if (target) {
      const top = target.getBoundingClientRect().top + window.scrollY - 100;
      window.scrollTo({ top, behavior: "instant" });
    }
  });
  await expect(marks.nth(1)).toHaveAttribute("aria-current", "true");

  await marks.nth(0).focus();
  await page.keyboard.press("Enter");
  await expect(marks.nth(0)).toHaveAttribute("aria-current", "true");

  // A strip jump lands the chunk below the stack and keeps its mark.
  await marks.nth(1).click();

  await expect(marks.nth(1)).toHaveAttribute("aria-current", "true");
  const readStackBottom = () =>
    page.evaluate(() =>
      Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--sticky-stack-h",
        ),
      ),
    );
  await expect
    .poll(async () => {
      const box = await page.locator("article#c2").boundingBox();
      return box === null ? -1 : box.y - (await readStackBottom());
    })
    .toBeGreaterThanOrEqual(0);
  await expect(marks.nth(1)).toHaveAttribute("aria-current", "true");
});

test("chunk shortcuts leave the risk checkbox focused and unchanged", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: 800 });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const checkbox = page
    .getByRole("checkbox", { name: /select flags on/i })
    .first();
  await checkbox.focus();
  const checked = await checkbox.isChecked();
  for (const key of ["j", "k"]) {
    await page.keyboard.press(key);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await expect(checkbox).toBeFocused();
    await expect(checkbox).toBeChecked({ checked });
  }
});

test("a chunk jump clears the sticky bars and leaves the old diff", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const first = page.locator("article#c1");
  await page.keyboard.press("j");
  const change = first
    .locator('[data-line-kind="add"], [data-line-kind="del"]')
    .first();
  await expect(change).toBeInViewport();
  await expect
    .poll(() =>
      change.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          ),
        );
      }),
    )
    .toBe(true);
  await first.locator("[data-line-stop]").first().focus();
  await page.keyboard.press("d");
  await expect(first.locator("table").first()).toHaveAttribute(
    "data-view",
    "split",
  );
  await page.keyboard.press("j");
  const next = page.locator("article#c2");
  await expect(next).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(next).toBeFocused();
  await expect(next.getByTestId("chunk-toggle")).toBeInViewport();
});

test("a diff table is one Tab stop and the arrows step its lines", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const table = page.locator("article#c1 table").first();
  const lines = table.locator("[data-line-stop]");
  await expect(table.locator('[tabindex="0"][data-line-stop]')).toHaveCount(1);

  await lines.first().focus();
  await page.keyboard.press("ArrowDown");

  await expect(lines.nth(1)).toBeFocused();
  await expect(table.locator('[tabindex="0"][data-line-stop]')).toHaveCount(1);
  await expect(lines.nth(1)).toHaveAttribute("tabindex", "0");

  await page.keyboard.press("Tab");

  // Tab moves on to the next control, in the table or past it, never to
  // another line.
  const focusIsOnALine = await page.evaluate(
    () => document.activeElement?.hasAttribute("data-line-stop") ?? false,
  );
  expect(focusIsOnALine).toBe(false);

  await test.step("a focused diff line keeps focus across the D view switch", async () => {
    // c1 changes one line, so it pairs a deletion with its addition in split.
    const card = page.locator("article#c1");
    await expect(table).toHaveAttribute("data-view", "unified");
    await lines.first().focus();

    await page.keyboard.press("d");

    await expect(table).toHaveAttribute("data-view", "split");
    await expect(card.locator("[data-line-stop]:focus")).toHaveCount(1);
  });
});

/** Lines the keyboard steps over a sticky edge in the line-stop tests. */
const LINE_STEPS = 4;
/** How far below the stack's bottom the covered line starts: under the card's pinned head. */
const COVERED_INSET_PX = 4;
/** How far above the bottom bar the start line ends, so the next line starts under it. */
const ABOVE_BAR_PX = 2;
const PINNED_TITLE_HEIGHT_PX = 34;
/** An upright phone, where a card's pinned head is its two-line phone height. */
const UPRIGHT_PHONE_VIEWPORT = { width: 390, height: 844 };
const MINIMUM_TARGET_PX = 24;
/** Wide enough for the page, narrow enough that the sidebar is the bottom bar. */
const BOTTOM_BAR_VIEWPORT = { width: 1000, height: 800 };

/** A line's top minus its card's pinned head's bottom: negative while covered. */
function readHeadClearance(line: Locator): Promise<number> {
  return line.evaluate((element) => {
    const head = element.closest("article")?.firstElementChild;
    if (head === null || head === undefined) {
      throw new Error("the line has no card head");
    }
    return (
      element.getBoundingClientRect().top - head.getBoundingClientRect().bottom
    );
  });
}

/**
 * A focused line's top, less how far its focus ring reaches above it, minus
 * its card's pinned head's bottom: negative while the ring is covered.
 */
function readRingClearance(line: Locator): Promise<number> {
  return line.evaluate((element) => {
    const head = element.closest("article")?.firstElementChild;
    if (head === null || head === undefined) {
      throw new Error("the line has no card head");
    }
    const style = getComputedStyle(element);
    const ringReach = Math.max(
      0,
      Number.parseFloat(style.outlineWidth) +
        Number.parseFloat(style.outlineOffset),
    );
    const ringTop = element.getBoundingClientRect().top - ringReach;
    return ringTop - head.getBoundingClientRect().bottom;
  });
}

/**
 * Focuses the last line of `#c2` and scrolls the line `LINE_STEPS` above it
 * under the card's pinned head; returns that covered line.
 */
async function coverLineUnderHead(page: Page): Promise<Locator> {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const lines = page.locator("article#c2 table [data-line-stop]");
  const lineCount = await lines.count();
  const target = lines.nth(lineCount - 1 - LINE_STEPS);
  await lines.last().focus();
  await target.evaluate((line, insetPx) => {
    const stackHeight = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--sticky-stack-h",
      ),
    );
    const top = line.getBoundingClientRect().top - (stackHeight + insetPx);
    window.scrollBy({ top, behavior: "instant" });
  }, COVERED_INSET_PX);
  expect(await readHeadClearance(target)).toBeLessThan(0);
  return target;
}

test("a line stepped to under the sticky bars comes out from under them", async ({
  page,
}) => {
  const target = await coverLineUnderHead(page);

  for (let step = 0; step < LINE_STEPS; step += 1) {
    await page.keyboard.press("ArrowUp");
  }

  await expect(target).toBeFocused();
  await expect.poll(() => readHeadClearance(target)).toBeGreaterThanOrEqual(0);
});

test.describe("an upright phone", () => {
  test.use({
    viewport: UPRIGHT_PHONE_VIEWPORT,
    hasTouch: true,
    isMobile: true,
  });

  test("a chunk's code starts closed and opens from its head or the switch", async ({
    page,
  }) => {
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const first = page.locator("article#c1");
    const firstLine = first.locator("[data-line-kind]").first();
    const showCode = first.getByRole("button", { name: /^Show code/ });
    await expect(showCode).toHaveAttribute("aria-expanded", "false");
    await expect(firstLine).toBeHidden();
    const target = await readBox(showCode);
    expect(target.height).toBeGreaterThanOrEqual(MINIMUM_TARGET_PX);

    await showCode.tap();
    await expect(firstLine).toBeVisible();
    await expect(showCode).toBeHidden();
    await expect(first.getByTestId("chunk-toggle")).toBeFocused();

    const secondLine = page.locator("article#c2 [data-line-kind]").first();
    await expect(secondLine).toBeHidden();
    const codeSwitch = page.getByRole("switch", { name: "Show all code" });
    await expect(codeSwitch).toHaveAttribute("aria-checked", "false");
    await codeSwitch.tap();
    await expect(codeSwitch).toHaveAttribute("aria-checked", "true");
    await expect(secondLine).toBeVisible();

    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    await expect(codeSwitch).toHaveAttribute("aria-checked", "true");
    await expect(firstLine).toBeVisible();
    await expect(secondLine).toBeVisible();
  });

  test("the pinned title follows the group and returns focus to its heading", async ({
    page,
  }) => {
    await storePhoneCodeShown(page);
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const groups = page.getByTestId("story-group");
    const pinned = page.getByTestId("sticky-group-title");
    await expect(pinned).toBeHidden();

    const first = groups.first();
    const second = groups.nth(1);
    const nextHeading = second.getByRole("heading", { level: 2 }).first();
    for (const group of [first, second, first]) {
      if (group === second) {
        const last = first.getByTestId("brief-chunk").last();
        await nextHeading.evaluate((element) =>
          element.scrollIntoView({ block: "center", behavior: "instant" }),
        );
        await expect(nextHeading).toBeInViewport();
        await expect(last).toBeInViewport();
        await expect(pinned).toBeVisible();

        await last.evaluate((element) => {
          const top = element.getBoundingClientRect().bottom;
          window.scrollBy({ top, behavior: "instant" });
        });
        await expect(nextHeading).toBeInViewport();
        await expect(pinned).toBeHidden();
      }
      const heading = group.getByRole("heading", { level: 2 }).first();
      const title = await heading.innerText();
      await heading.evaluate((element) => {
        const top = element.getBoundingClientRect().bottom;
        window.scrollBy({ top, behavior: "instant" });
      });
      await expect(pinned).toContainText(title);
    }

    const header = await readBox(page.getByRole("banner").first());
    const row = await readBox(pinned);
    const gap = Math.abs(row.y - getBottom(header));
    expect(gap).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
    expect(row.height).toBe(PINNED_TITLE_HEIGHT_PX);
    const total = await groups.count();
    await expect(pinned).toContainText(`1/${String(total)}`);

    const chunk = first.getByTestId("brief-chunk").first();
    await chunk.evaluate((element) => {
      const top = element.getBoundingClientRect().top;
      window.scrollBy({ top, behavior: "instant" });
    });
    const fileHead = chunk.locator(":scope > :first-child");
    await expect
      .poll(async () => {
        const head = await readBox(fileHead);
        const offset = head.y - getBottom(row);
        return Math.abs(offset);
      })
      .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);

    await expect(fileHead).toHaveAttribute("data-stuck", "");

    await pinned.tap();
    await expect(
      first.getByRole("heading", { level: 2 }).first(),
    ).toBeFocused();
    await expect(pinned).toBeHidden();
  });

  test("the pinned controls hand focus to the next group on scroll", async ({
    page,
  }) => {
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const groups = page.getByTestId("story-group");
    const chunk = groups.first().getByTestId("brief-chunk").first();
    await chunk.evaluate((element) =>
      element.scrollIntoView({ behavior: "instant" }),
    );
    const pinned = page.getByTestId("sticky-group-title");
    await pinned.focus();
    const next = groups.nth(1).getByRole("heading", { level: 2 }).first();
    await next.evaluate((element) => {
      const top = element.getBoundingClientRect().bottom;
      window.scrollBy({ top, behavior: "instant" });
    });
    await expect(next).toBeFocused();
  });

  test("Tab follows the next heading across the gap between pins", async ({
    page,
  }) => {
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const groups = page.getByTestId("story-group");
    const last = groups.first().getByTestId("brief-chunk").last();
    const next = groups.nth(1).getByRole("heading", { level: 2 }).first();
    const pinned = page.getByTestId("sticky-group-title");
    await next.evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await pinned.focus();
    const row = await readBox(pinned);
    await last.evaluate(
      (element, middle) => {
        const top = element.getBoundingClientRect().bottom - middle;
        window.scrollBy({ top, behavior: "instant" });
      },
      row.y + row.height / 2,
    );
    await expect(pinned).toBeHidden();
    await expect(next).toBeFocused();

    await next.evaluate((element) => {
      const top = element.getBoundingClientRect().bottom;
      window.scrollBy({ top, behavior: "instant" });
    });
    await expect(pinned).toBeVisible();
    await page.keyboard.press("Tab");
    const focused = groups.nth(1).locator(":focus");
    await expect(focused).toBeVisible();
    const control = await readBox(focused);
    expect(control.y).toBeGreaterThanOrEqual(getBottom(row));

    await next.evaluate((element) => {
      const top = element.getBoundingClientRect().bottom;
      window.scrollBy({ top, behavior: "instant" });
    });
    await pinned.focus();
    await next.evaluate(
      (element, middle) => {
        const top = element.getBoundingClientRect().bottom - middle;
        window.scrollBy({ top, behavior: "instant" });
      },
      row.y + row.height / 2,
    );
    await expect(pinned).toBeHidden();
    await expect(next).toBeFocused();
  });

  test("Tab reveals the next group control above the phone bar", async ({
    page,
  }) => {
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const group = page.getByTestId("story-group").nth(1);
    const heading = group.getByRole("heading", { level: 2 }).first();
    const trigger = group.getByTestId("core-lines-disclosure").first();
    const bar = await readBox(page.getByTestId("phone-bar"));
    await trigger.evaluate((element) => {
      const top = element.getBoundingClientRect().top - window.innerHeight;
      window.scrollBy({ top, behavior: "instant" });
    });
    await heading.evaluate((element) => element.focus({ preventScroll: true }));
    await page.keyboard.press("Tab");

    await expect(trigger).toBeFocused();
    await expect
      .poll(async () => getBottom(await readBox(trigger)))
      .toBeLessThan(bar.y);
  });

  test("group details expand in place and reset at the next group", async ({
    page,
  }) => {
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const groups = page.getByTestId("story-group");
    const first = groups.first();
    const summary = await first.getByRole("paragraph").first().innerText();
    const chunk = first.getByTestId("brief-chunk").first();
    await chunk.evaluate((element) => {
      const top = element.getBoundingClientRect().top;
      window.scrollBy({ top, behavior: "instant" });
    });
    const toggle = page.getByRole("button", { name: "Change-group details" });
    const pinned = page.getByTestId("sticky-group-title");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    const before = await page.evaluate(() => window.scrollY);
    const root = page.locator("html");
    const stack = await root.evaluate((element) =>
      getComputedStyle(element).getPropertyValue("--sticky-stack-h"),
    );
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const detailsId = await toggle.getAttribute("aria-controls");
    const details = page.locator(`[id="${detailsId}"]`);
    await expect(details).toHaveText(summary);
    await expect(root).toHaveCSS("--sticky-stack-h", stack);
    await toggle.press("Tab");
    await expect(details).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(details).toBeHidden();
    await toggle.tap();
    const fullTitle = await readBox(pinned);
    expect(fullTitle.height).toBeGreaterThan(PINNED_TITLE_HEIGHT_PX);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    await toggle.tap();
    await expect(details).toBeHidden();
    await toggle.press("Enter");
    await expect(details).toBeVisible();
    await toggle.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(details).toBeHidden();

    await toggle.tap();
    const next = groups.nth(1).getByRole("heading", { level: 2 }).first();
    await next.evaluate((element) => {
      const top = element.getBoundingClientRect().bottom;
      window.scrollBy({ top, behavior: "instant" });
    });
    await expect(pinned).toContainText(await next.innerText());
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  test("a line stepped to under the card head clears it with its ring", async ({
    page,
  }) => {
    await storePhoneCodeShown(page);
    const target = await coverLineUnderHead(page);

    for (let step = 0; step < LINE_STEPS; step += 1) {
      await page.keyboard.press("ArrowUp");
    }

    await expect(target).toBeFocused();
    await expect
      .poll(() => readRingClearance(target))
      .toBeGreaterThanOrEqual(0);
  });
});

test("a line stepped to over the bottom bar comes out above it", async ({
  page,
}) => {
  await page.setViewportSize(BOTTOM_BAR_VIEWPORT);
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const bar = page.getByTestId("sidebar-bar");
  await expect(bar).toBeVisible();
  const lines = page.locator("article#c2 table [data-line-stop]");
  const lineCount = await lines.count();
  const start = lines.nth(lineCount - 1 - LINE_STEPS);
  const target = lines.last();
  await start.focus();
  const barTop = await bar.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  await start.evaluate((line, bottom) => {
    const top = line.getBoundingClientRect().bottom - bottom;
    window.scrollBy({ top, behavior: "instant" });
  }, barTop - ABOVE_BAR_PX);
  const readBarOverlap = (line: Locator) =>
    line.evaluate(
      (element, top) => element.getBoundingClientRect().bottom - top,
      barTop,
    );
  expect(
    await readBarOverlap(lines.nth(lineCount - LINE_STEPS)),
  ).toBeGreaterThan(0);

  for (let step = 0; step < LINE_STEPS; step += 1) {
    await page.keyboard.press("ArrowDown");
  }

  await expect(target).toBeFocused();
  await expect.poll(() => readBarOverlap(target)).toBeLessThanOrEqual(0);
});

const SHORT_DESKTOP = { width: 1440, height: 480 };
const TALL_DESKTOP = { width: 1440, height: 920 };
const WHEEL_STEP_PX = 80;

async function expectPageWheel(target: Locator) {
  const page = target.page();
  await target.evaluate((element) =>
    element.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await target.hover();
  const readScroll = () => page.evaluate(() => window.scrollY);
  const before = await readScroll();

  await page.mouse.wheel(0, WHEEL_STEP_PX);

  await expect.poll(readScroll).toBeGreaterThan(before);
}

test("wheeling over a tall change-group card scrolls the page", async ({
  page,
}) => {
  await page.setViewportSize(SHORT_DESKTOP);
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const cards = page.getByTestId("story-group").locator(":scope > article");
  const first = cards.first();
  const risks = cards.getByRole("region").last();

  await expectPageWheel(first.getByRole("heading", { level: 2 }));
  await expectPageWheel(first.getByRole("paragraph").first());
  await expectPageWheel(first.getByRole("toolbar"));
  await expectPageWheel(risks.getByRole("listitem").first().locator("bdi"));

  await risks.focus();
  const before = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("PageDown");
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(before);
  await expect(risks).toBeFocused();

  const offsets = await cards
    .locator("*")
    .evaluateAll(
      (elements) =>
        elements.filter((element) => element.scrollTop !== 0).length,
    );
  expect(offsets).toBe(0);
});

test("risk actions stay in place when selecting and clearing a file", async ({
  page,
}) => {
  await page.setViewportSize(TALL_DESKTOP);
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const surface = page
    .getByRole("region", { name: /Risk surface of/ })
    .filter({ has: page.getByRole("checkbox") })
    .first();
  const row = surface.getByRole("listitem").first();
  const box = row.getByRole("checkbox");
  const label = row.locator("label");
  const name = row.locator("bdi");
  const address = surface.getByRole("button", { name: "Address selected" });
  const dismiss = surface.getByRole("button", { name: /Dismiss selected/ });
  const clear = surface.getByRole("button", { name: "Clear selection" });
  await surface.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const heading = surface.getByRole("heading", { name: "Risk surface" });
  const files = surface.getByText(/^\d+ files?$/);
  await expect
    .poll(async () => {
      const [titleBox, countBox] = await Promise.all([
        readBox(heading),
        readBox(files),
      ]);
      return Math.abs(getMiddle(countBox) - getMiddle(titleBox));
    })
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  const before = await readBox(name);
  const center = getMiddle(await readBox(label));
  expect(Math.abs(center - getMiddle(before))).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  await expect(address).toBeDisabled();
  await expect(dismiss).toBeDisabled();
  await expect(clear).toBeDisabled();
  await box.press("Space");
  await expect(address).toBeEnabled();
  await expect(dismiss).toBeEnabled();
  await expect(clear).toBeEnabled();
  // The disabled button already has a border. Check the enabled style after it settles.
  await clear.evaluate(async (button) => {
    await Promise.all(
      button.getAnimations().map((animation) => animation.finished),
    );
  });
  await expect(clear).toHaveCSS("border-top-style", "solid");
  await expect(clear).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  expect(Math.abs((await readBox(name)).y - before.y)).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
  await clear.click();
  await expect(box).not.toBeChecked();
  await expect(address).toBeDisabled();
  await expect(dismiss).toBeDisabled();
  expect(Math.abs((await readBox(name)).y - before.y)).toBeLessThanOrEqual(
    EDGE_TOLERANCE_PX,
  );
});

test("a fitting change-group card pins until its group ends", async ({
  page,
}) => {
  await page.setViewportSize(TALL_DESKTOP);
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const groups = page.getByTestId("story-group");
  const card = groups.first().locator(":scope > article");
  const toolbar = page.getByTestId("reading-toolbar");

  await groups
    .first()
    .evaluate((group) =>
      group.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  await expect
    .poll(async () => {
      const top = (await readBox(card)).y;
      const bottom = getBottom(await readBox(toolbar));
      return Math.abs(top - bottom);
    })
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);

  await page.setViewportSize(SHORT_DESKTOP);
  await expect
    .poll(async () => {
      const groupTop = (await readBox(groups.first())).y;
      const cardTop = (await readBox(card)).y;
      return Math.abs(cardTop - groupTop);
    })
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await page.setViewportSize(TALL_DESKTOP);
  await expect(card).toBeInViewport({ ratio: 1 });

  await groups
    .nth(1)
    .evaluate((group) =>
      group.scrollIntoView({ block: "start", behavior: "instant" }),
    );
  await expect(card).not.toBeInViewport();
});

test("the PR view and comparison filters use the full inset track", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1350, height: 900 });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  const filters = page.getByRole("navigation", {
    name: "Brief view and compare",
  });
  const selected = filters.locator("input:checked + label");
  await expect(selected).toHaveCount(2);
  for (const label of await selected.all()) {
    await expect(label).toHaveCSS("height", "30px");
    await expect(label).toHaveCSS("box-shadow", /inset/);
    await expect(label).toHaveCSS("padding-inline-start", "10px");
    await expect(label).toHaveCSS("border-radius", "5px");
  }
});

test("narrow read-through keeps both directions above the viewed action", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.keyboard.press("z");
  const footer = page.getByTestId("chunk-footer");
  const previous = await readBox(
    footer.getByRole("button", { name: /^Previous/ }),
  );
  const next = await readBox(footer.getByRole("button", { name: /^Next/ }));
  const mark = await readBox(footer.getByRole("button", { name: /^Mark/ }));
  expect(previous.y).toBe(next.y);
  expect(mark.y).toBeGreaterThan(getBottom(next));
});

test("the review editor clears the actions on a short screen", async ({
  page,
}) => {
  await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.setViewportSize({ width: 667, height: 320 });
  const editor = page.getByRole("textbox", { name: "Review comment" });
  const cancel = page.getByRole("button", { name: "Keep reviewing" });
  await expect(editor).toBeInViewport({ ratio: 0.4 });
  await editor.focus();
  await expect(editor).toBeInViewport({ ratio: 1 });
  const field = await readBox(editor);
  const action = await readBox(cancel);
  expect(getBottom(field)).toBeLessThan(action.y);
});
