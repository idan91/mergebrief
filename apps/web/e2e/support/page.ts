import { expect, type Locator, type Page } from "@playwright/test";

import {
  PHONE_CODE_COOKIE,
  PHONE_CODE_SHOWN,
} from "../../src/features/brief/ui/components/BriefView/reading/consts";
import { SHORTCUTS_LIVE_ATTRIBUTE } from "../../src/features/brief/ui/hooks/consts";
import { E2E_BASE_URL } from "../harness/env";

export const SHORTCUTS_DIALOG_SELECTOR =
  '[aria-labelledby="shortcuts-modal-heading"]';

/** The shortcuts dialog's outer wrapper, `display:none` while closed. */
export function shortcutsDialog(page: Page): Locator {
  return page.locator(SHORTCUTS_DIALOG_SELECTOR);
}

/**
 * How long a page gets to hydrate. A built page takes well under a second on
 * a developer machine; the rest is margin for a loaded CI runner.
 */
const HYDRATION_BUDGET_MS = 10_000;

interface WaitOptions {
  timeout?: number;
}

/**
 * Resolve once the Inbox rows have settled after their first-load fade. The
 * list flips the mark from a timer its own mount effect starts, and Home
 * hydrates in one commit, so every Home key listener is bound by then.
 */
export async function waitForFirstLoad(
  page: Page,
  { timeout = HYDRATION_BUDGET_MS }: WaitOptions = {},
): Promise<void> {
  await expect(page.locator('[data-first-load="false"]')).toBeAttached({
    timeout,
  });
}

/**
 * Click until the click's effect lands, for a page that carries no hydration
 * mark: a click sent before hydration is lost with no DOM signal.
 */
export async function clickUntilLanded(
  target: Locator,
  landed: () => Promise<void>,
  { timeout = HYDRATION_BUDGET_MS }: WaitOptions = {},
): Promise<void> {
  await expect(async () => {
    await target.click();
    await landed();
  }).toPass({ timeout });
}

/** How long one press waits for the shortcuts dialog before pressing again. */
const SHORTCUT_ANSWER_MS = 500;

/**
 * Resolve once a Brief's shortcut listener is bound: the effect that binds
 * it marks the root element, so a key pressed after this is not lost to
 * hydration.
 */
export async function waitForShortcutsBound(
  page: Page,
  { timeout = HYDRATION_BUDGET_MS }: WaitOptions = {},
): Promise<void> {
  await expect(page.locator(`html[${SHORTCUTS_LIVE_ATTRIBUTE}]`)).toBeAttached({
    timeout,
  });
}

/**
 * Resolve once a Brief answers its shortcuts: one press after the listener
 * is bound opens the shortcuts dialog, which shows the keys are on, and is
 * repeated only if it went unanswered. The dialog is closed again before
 * returning.
 */
export async function waitForInteractive(
  page: Page,
  { timeout = HYDRATION_BUDGET_MS }: WaitOptions = {},
): Promise<void> {
  await waitForShortcutsBound(page, { timeout });
  const dialog = shortcutsDialog(page);
  await expect(async () => {
    await page.keyboard.press("Shift+Slash");
    await expect(dialog).toBeVisible({ timeout: SHORTCUT_ANSWER_MS });
  }).toPass({ timeout });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

/** A diff table whose colours are on the way, its code hidden or shown plain. */
const UNCOLOURED_TABLE_SELECTOR = "tbody[data-tokens]";

/**
 * Resolve once no diff on a hydrated page is waiting on its colours. The
 * server sends its rows without the mark, so a call before hydration returns
 * at once.
 */
export async function waitForColours(
  page: Page,
  { timeout = HYDRATION_BUDGET_MS }: WaitOptions = {},
): Promise<void> {
  await expect(page.locator(UNCOLOURED_TABLE_SELECTOR)).toHaveCount(0, {
    timeout,
  });
}

/**
 * Resolve once no diff is still loading or waiting on its colours. Both land
 * after first paint and move the rows below them, so a click aimed before
 * then can land on whatever moved under the pointer.
 */
export async function waitForSettledDiffs(
  page: Page,
  { timeout = HYDRATION_BUDGET_MS }: WaitOptions = {},
): Promise<void> {
  await page.waitForFunction(
    (uncolouredTable) => {
      const loading = document.querySelector("main [aria-busy='true']");
      const uncoloured = document.querySelector(uncolouredTable);
      return loading === null && uncoloured === null;
    },
    UNCOLOURED_TABLE_SELECTOR,
    { timeout },
  );
}

/** Frames in a row without movement that count as a page at rest. */
const REST_FRAMES = 10;

/** How far the target and the page moved over the next `frames` frames. */
async function measureDrift(element: Element, frames: number): Promise<number> {
  const { top } = element.getBoundingClientRect();
  const { scrollY } = window;
  let drift = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    await new Promise(requestAnimationFrame);
    const targetDrift = Math.abs(element.getBoundingClientRect().top - top);
    const pageDrift = Math.abs(window.scrollY - scrollY);
    drift = Math.max(drift, targetDrift, pageDrift);
  }
  return drift;
}

/**
 * Centre a target of the Full brief and resolve once it stays there. Groups
 * mount as the scroll reaches them, and their measured heights move the rows
 * below after `waitForSettledDiffs` has already returned.
 */
export async function scrollToRest(target: Locator): Promise<void> {
  await expect(async () => {
    await target.evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await waitForSettledDiffs(target.page());
    expect(await target.evaluate(measureDrift, REST_FRAMES)).toBe(0);
  }).toPass({ timeout: HYDRATION_BUDGET_MS });
}

/**
 * Resolve once a target and the page hold still, moving neither. A scroll
 * shifts which cards are mounted, and the cards above settle by a fraction of
 * a pixel a frame later, which the browser can answer with a scroll of its own.
 */
export async function waitForRest(target: Locator): Promise<void> {
  await expect(async () => {
    expect(await target.evaluate(measureDrift, REST_FRAMES)).toBe(0);
  }).toPass({ timeout: HYDRATION_BUDGET_MS });
}

/**
 * Navigate to a brief URL (repo route) and wait for it to answer its keys.
 * The perf suite's gate: it does not wait for the diffs.
 */
export async function gotoBrief(
  page: Page,
  path: string,
  options?: WaitOptions,
): Promise<void> {
  await page.goto(path);
  await waitForInteractive(page, options);
}

/** `gotoBrief`, then the diffs at rest: the way onto a brief a test will click. */
export async function gotoSettledBrief(
  page: Page,
  path: string,
): Promise<void> {
  await gotoBrief(page, path);
  await waitForSettledDiffs(page);
}

/**
 * Stores a phone reader's choice to show every chunk's code, so a Brief
 * loaded after this arrives with its chunks open, as a wide screen's does.
 */
export async function storePhoneCodeShown(page: Page): Promise<void> {
  await page
    .context()
    .addCookies([
      { name: PHONE_CODE_COOKIE, value: PHONE_CODE_SHOWN, url: E2E_BASE_URL },
    ]);
}
