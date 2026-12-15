// An Operator works the Instance settings over the real API. A ticket tracker
// is set up, changed and removed with one write each, a cancelled removal and
// a malformed key send nothing, and every step leaves focus on a named control.
import { expect, test, type Page } from "@playwright/test";

import { buildStorageState, E2E_OPERATOR } from "../harness/env";
import { clickUntilLanded } from "../support/page";

const SETTINGS_API_PREFIX = "/api/instance-settings/";
const REPOSITORY = "octo/hello";
const MALFORMED_KEY = "not-a-key";
const TOUCH_TARGET_HEIGHT = 44;
/** How long one click waits for its effect before it is sent again. */
const CLICK_ANSWER_MS = 500;

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  await page
    .context()
    .addCookies(buildStorageState(E2E_OPERATOR.cookie).cookies);
});

/** The method and status of every write the page sends to the settings API, in order. */
function recordSettingsWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("response", (response) => {
    const request = response.request();
    const { pathname } = new URL(response.url());
    if (
      request.method() !== "GET" &&
      pathname.startsWith(SETTINGS_API_PREFIX)
    ) {
      writes.push(`${request.method()} ${String(response.status())}`);
    }
  });
  return writes;
}

test("an Operator sets up, changes and removes the GitHub Issues tracker", async ({
  page,
}) => {
  const writes = recordSettingsWrites(page);
  await page.goto("/settings?tab=instance&section=connections");
  const trackers = page.getByLabel("Ticket trackers");
  const row = trackers.locator("li", { hasText: "GitHub Issues" }).first();
  const setUp = page.getByRole("button", { name: "Set up GitHub Issues" });
  const manage = page.getByRole("button", { name: "Manage GitHub Issues" });
  const edit = page.getByRole("button", { name: "Edit GitHub Issues" });
  const repository = row.getByRole("textbox");
  const save = trackers.getByRole("button", { name: "Save", exact: true });

  await clickUntilLanded(setUp, async () => {
    await expect(repository).toBeVisible({ timeout: CLICK_ANSWER_MS });
  });
  await expect(repository).toBeFocused();
  await save.click();
  await expect(edit).toBeFocused();
  await expect(row).toContainText(
    "Reads issues from each pull request's own repository.",
  );

  await page.reload();
  await expect(row.getByText("On", { exact: true })).toBeVisible();
  await clickUntilLanded(manage, async () => {
    await expect(edit).toBeVisible({ timeout: CLICK_ANSWER_MS });
  });
  await edit.click();
  await expect(repository).toBeFocused();
  await page.keyboard.type(REPOSITORY);
  await save.click();
  await expect(row).toContainText(`Reads issues from ${REPOSITORY}.`);
  await expect(edit).toBeFocused();

  const remove = row.getByRole("button", { name: /^Remove / });
  const dialog = page.getByRole("dialog", {
    name: "Stop reading GitHub Issues?",
  });
  await remove.click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(remove).toBeFocused();
  expect(writes).toEqual(["POST 201", "PUT 200"]);

  await remove.click();
  await dialog.getByRole("button", { name: "Stop reading" }).click();
  await expect(setUp).toBeFocused();
  await expect(row.getByText("Off", { exact: true })).toBeVisible();
  expect(writes).toEqual(["POST 201", "PUT 200", "DELETE 200"]);
});

test("a cancelled removal on Access sends nothing and returns focus", async ({
  page,
}) => {
  const writes = recordSettingsWrites(page);
  await page.goto("/settings?tab=instance&section=access");
  const remove = page.getByRole("button", { name: /^Remove / }).first();
  const dialog = page.getByRole("dialog");

  await clickUntilLanded(remove, async () => {
    await expect(dialog).toBeVisible({ timeout: CLICK_ANSWER_MS });
  });
  await expect(dialog).toContainText("from the access list?");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(remove).toBeFocused();
  expect(writes).toEqual([]);
});

test.describe("Connections on touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a malformed provider key is refused before any request is sent", async ({
    page,
  }) => {
    const writes = recordSettingsWrites(page);
    await page.goto("/settings?tab=instance&section=connections");
    const connect = page.getByRole("button", { name: "Connect Anthropic" });
    const row = page.locator("li", { hasText: "Anthropic" }).first();
    const key = row.getByLabel("Key", { exact: true });

    await expect(connect).toBeVisible();
    const target = await connect.boundingBox();
    expect(target?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_HEIGHT);

    await clickUntilLanded(connect, async () => {
      await expect(key).toBeVisible({ timeout: CLICK_ANSWER_MS });
    });
    await expect(key).toBeFocused();
    await page.keyboard.type(MALFORMED_KEY);
    await page.keyboard.press("Enter");
    await expect(key).toBeVisible();
    await expect(key).toHaveAttribute("aria-invalid", "true");
    await row.getByRole("button", { name: "Cancel" }).click();
    await expect(connect).toBeFocused();
    expect(writes).toEqual([]);
  });
});

test("a focused daily cap draft survives folding the Instance rail", async ({
  page,
}) => {
  const wide = { width: 881, height: 800 };
  const narrow = { width: 880, height: 800 };
  const address = "/settings?tab=instance&section=overview";
  await page.setViewportSize(wide);
  await page.goto(address);
  const sections = page.getByRole("tablist", { name: "Instance sections" });
  const cap = page.getByRole("textbox", { name: "Daily cap" });
  await cap.fill("123");
  await expect(sections).toHaveAttribute("aria-orientation", "vertical");

  await page.setViewportSize(narrow);
  await expect(sections).toHaveAttribute("aria-orientation", "horizontal");
  await expect(cap).toBeFocused();
  await expect(cap).toHaveValue("123");
  await expect(page).toHaveURL(address);

  await page.setViewportSize(wide);
  await expect(sections).toHaveAttribute("aria-orientation", "vertical");
  await expect(cap).toBeFocused();
  await expect(cap).toHaveValue("123");
  await sections.getByRole("tab", { name: "Overview" }).press("ArrowDown");
  await expect(
    sections.getByRole("tab", { name: /Connections/ }),
  ).toBeFocused();
  await expect(page).toHaveURL(/section=connections/);

  await page.setViewportSize(narrow);
  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL(address);
  await expect(cap).toHaveValue("123");
});
