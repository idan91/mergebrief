// A Back while the search field's own writes are still loading. The field
// wrote the very text Back lands on, so the address alone cannot tell the
// two apart: the field has to take the entry's text, not keep its own.
import { expect, test } from "@playwright/test";

import { collectPageFaults } from "../support/console";
import {
  EDGE_TOLERANCE_PX,
  getBottom,
  getMiddle,
  readBox,
} from "../support/geometry";
import { waitForFirstLoad } from "../support/page";

const SEARCH_READS = "**/api/inbox?*q=*";
/** Longer than the field's pause, so each burst of typing is written. */
const PAST_THE_PAUSE_MS = 400;

test("Back onto an older search puts that search in the field", async ({
  page,
}) => {
  const faults = collectPageFaults(page);
  await page.goto("/?q=ledg&review=updated");
  await waitForFirstLoad(page);
  const field = page.getByRole("searchbox", {
    name: "Search briefs by title or number",
  });
  await expect(field).toHaveValue("ledg");

  // A second history entry: Home with no search.
  await page.getByRole("link", { name: "MergeBrief", exact: true }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(field).toHaveValue("");

  // Hold every search read, so nothing the field writes arrives.
  let releaseReads = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    releaseReads = resolve;
  });
  await page.route(SEARCH_READS, async (route) => {
    await held;
    await route.continue();
  });
  await page.keyboard.press("/");
  await page.keyboard.type("ledg");
  await page.waitForTimeout(PAST_THE_PAUSE_MS);
  await page.keyboard.type("er");
  await page.waitForTimeout(PAST_THE_PAUSE_MS);
  await expect(field).toHaveValue("ledger");

  await page.goBack();
  releaseReads();

  await expect(page).toHaveURL(/q=ledg&review=updated$/);
  await expect(field).toHaveValue("ledg");
  // The entry Back left holds the field's last write; Forward brings it back.
  await page.goForward();
  await expect(page).toHaveURL(/[?&]q=ledger$/);
  await expect(field).toHaveValue("ledger");

  expect(faults).toEqual([]);
});

test("review counts follow the menu and history and preserve other filters", async ({
  page,
}) => {
  await page.goto("/?q=ledger&author=others&sort=created");
  await waitForFirstLoad(page);
  const updated = page.getByRole("button", { name: "Updated 1", exact: true });
  const fresh = page.getByRole("button", { name: "New 3", exact: true });
  await updated.press("Space");
  await expect(updated).toHaveAttribute("aria-pressed", "true");
  await expect(updated).toBeFocused();
  await page.getByRole("button", { name: /^Review / }).click();
  await page.getByRole("option", { name: "New", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(fresh).toHaveAttribute("aria-pressed", "true");
  await expect(updated).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: "MergeBrief", exact: true }).click();
  await expect(updated).toHaveAttribute("aria-pressed", "false");
  await page.goBack();
  await expect(fresh).toHaveAttribute("aria-pressed", "true");
  await updated.click();
  await expect(fresh).toHaveAttribute("aria-pressed", "false");
  await expect(updated).toHaveAttribute("aria-pressed", "true");
  await updated.click();
  await expect(updated).toHaveAttribute("aria-pressed", "false");
  const params = new URL(page.url()).searchParams;
  expect(Object.fromEntries(params)).toEqual({
    q: "ledger",
    author: "others",
    sort: "created",
  });
  await page.goForward();
  await expect(page).toHaveURL(/\/$/);
});

test("separates filter choices and rounds counts at large text sizes", async ({
  page,
}) => {
  await page.goto("/");
  await waitForFirstLoad(page);
  await page.getByRole("button", { name: "Status", exact: true }).click();
  const open = page.getByRole("option", { name: "Open", exact: true });
  const draft = page.getByRole("option", { name: "Draft", exact: true });
  await draft.click();
  await expect(draft).toHaveAttribute("aria-selected", "false");
  await draft.click();
  await expect(open).toHaveAttribute("aria-selected", "true");
  await expect(draft).toHaveAttribute("aria-selected", "true");
  expect(
    (await readBox(draft)).y - getBottom(await readBox(open)),
  ).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addStyleTag({ content: "html {font-size: 200% !important}" });
  const updated = page.getByRole("button", { name: /^Updated [0-9]/ });
  await updated.click();
  await expect(updated).toHaveAttribute("aria-pressed", "true");
  await expect(updated).toHaveCSS("border-top-left-radius", "8px");
});

test("Updated keeps actions above filters and Clear refocuses search", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await waitForFirstLoad(page);
  const updated = page.getByRole("button", { name: "Updated 1", exact: true });
  const newBrief = page.getByRole("button", { name: "New brief", exact: true });
  const resting = await readBox(newBrief);
  await updated.press("Space");
  await expect(updated).toHaveAttribute("aria-pressed", "true");
  const middle = getMiddle(
    await readBox(page.getByRole("button", { name: "Status", exact: true })),
  );
  const action = await readBox(newBrief);
  expect(Math.abs(action.y - resting.y)).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  expect(action.y + action.height).toBeLessThan(middle);
  for (const name of ["More filters", "Clear filters"]) {
    const control = await readBox(
      page.getByRole("button", { name, exact: true }),
    );
    expect(Math.abs(getMiddle(control) - middle)).toBeLessThanOrEqual(
      EDGE_TOLERANCE_PX,
    );
  }
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .press("Enter");
  await expect(updated).toHaveAttribute("aria-pressed", "false");
  await expect(
    page.getByLabel("Search briefs by title or number"),
  ).toBeFocused();
});
