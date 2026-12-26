// An Operator works the Instance settings over the real API. A ticket tracker
// is set up, changed and removed with one write each, a cancelled removal and
// a malformed key send nothing, and every step leaves focus on a named control.
import { expect, test, type Page } from "@playwright/test";

import { buildStorageState, E2E_OPERATOR } from "../harness/env";
import { clickUntilLanded } from "../support/page";
import { expectNoSeriousAxeViolations } from "../support/axe";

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

test("the selected settings section keeps focus across the picker breakpoint", async ({
  page,
}) => {
  const tabs = { width: 760, height: 760 };
  await page.setViewportSize(tabs);
  await page.goto("/settings?tab=instance&section=overview");
  await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();
  const connections = page.getByRole("tab", { name: "Connections" });
  await connections.focus();
  await connections.press("Enter");
  await expect(connections).toHaveAttribute("aria-selected", "true");
  await page.setViewportSize({ width: 759, height: tabs.height });
  const picker = page.getByRole("button", {
    name: /Instance sections Connections/,
  });
  await expect(picker).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Connections", exact: true }),
  ).toHaveCount(1);
  await picker.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.setViewportSize(tabs);
  await expect(connections).toBeFocused();
});

test("a blurred selector leaves focus and scroll alone on resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 760, height: 540 });
  await page.goto("/settings?tab=instance&section=connections");
  await expect(
    page.getByRole("button", { name: "Set up GitHub Issues" }),
  ).toBeVisible();
  const tab = page.getByRole("tab", { name: "Connections" });
  await tab.focus();
  await tab.blur();
  await page.evaluate(() => window.scrollTo(0, 800));
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(500);
  await page.setViewportSize({ width: 759, height: 540 });
  const picker = page.getByRole("button", {
    name: /Instance sections Connections/,
  });
  await expect(picker).toBeVisible();
  await expect(picker).not.toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
});

test("a phone gets the section picker before hydration", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/*.js", (route) => route.abort());
  await page.goto("/settings?tab=instance&section=connections");
  await expect(
    page.getByRole("button", { name: /Instance sections Connections/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("tablist", { name: "Instance sections" }),
  ).toBeHidden();
});

test("repository choices and focus fit a narrow setup form", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/settings?tab=instance&section=connections");
  const local = page.getByRole("radio", {
    name: "Each pull request's own repository",
  });
  await clickUntilLanded(
    page.getByRole("button", { name: "Set up GitHub Issues" }),
    async () => {
      await expect(local).toBeVisible({ timeout: CLICK_ANSWER_MS });
    },
  );
  const shared = page.getByRole("radio", { name: "Shared repository" });
  await local.press("ArrowRight");
  await expect(shared).toBeChecked();
  const choices = page.locator('input[name^="issue-source-"] + label');
  await expect(choices).toHaveCount(2);
  for (const choice of await choices.all()) {
    await expect(choice).toBeInViewport({ ratio: 1 });
    await expect(choice).toHaveCSS("border-radius", "5px");
  }
  await expect(
    page.locator('input[name^="issue-source-"]:focus + label'),
  ).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  const field = page.getByRole("textbox", { name: "Issues repository" });
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS("border-radius", "8px");
});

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
  const local = row.getByRole("radio", {
    name: "Each pull request's own repository",
  });
  const shared = row.getByRole("radio", { name: "Shared repository" });
  const repository = row.getByRole("textbox");
  const save = trackers.getByRole("button", { name: "Save", exact: true });

  await clickUntilLanded(setUp, async () => {
    await expect(local).toBeVisible({ timeout: CLICK_ANSWER_MS });
  });
  await expect(local).toBeChecked();
  await expect(local).toBeFocused();
  await expect(repository).toBeHidden();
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
  await expect(local).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(shared).toBeChecked();
  await expect(save).toBeDisabled();
  await repository.fill(REPOSITORY);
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

  await page.setViewportSize({ width: 320, height: 800 });
  await expect(
    page.getByRole("button", { name: "Instance sections Overview" }),
  ).toBeVisible();
  await expect(cap).toBeFocused();
  await expect(cap).toHaveValue("123");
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

test("the narrow section picker follows deep links and returns focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/settings?tab=instance&section=data");
  const picker = page.getByRole("button", { name: "Instance sections Data" });
  await expect(picker).toBeInViewport({ ratio: 1 });
  await picker.click();
  await page.getByRole("option", { name: "Access" }).click();
  await expect(page).toHaveURL(/section=access/);
  await expect(
    page.getByRole("button", { name: "Instance sections Access" }),
  ).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Access", exact: true }),
  ).toBeVisible();
});

for (const { width, hasTouch } of [
  { width: 320, hasTouch: true },
  { width: 390, hasTouch: true },
  { width: 1380, hasTouch: false },
]) {
  test.describe(() => {
    test.use({ hasTouch });
    test(`Combined previews a subscription without saving at ${width}px`, async ({
      page,
    }, testInfo) => {
      const writes = recordSettingsWrites(page);
      await page.setViewportSize({ width, height: 900 });
      const explanation =
        "Starting a high-level explanation counts as one run toward the same daily cap as briefs. Reusing an answer uses none.";
      await page.goto("/settings?tab=instance&section=overview");
      const daily = page.getByRole("region", {
        name: "Daily runs",
        exact: true,
      });
      await expect(daily).toContainText(explanation);
      await daily.screenshot({
        path: testInfo.outputPath(`overview-${width}.png`),
      });

      await page.goto("/settings?tab=instance&section=generation");
      const form = page.getByRole("form", {
        name: "High-level explanation",
        exact: true,
      });
      const picker = form.getByRole("button", { name: /^Provider/ });
      await expect(picker).toBeVisible();
      const follow = form.getByRole("checkbox", {
        name: "Use the same provider and model",
      });
      const shared = form.getByRole("checkbox", {
        name: "Use the shared generation budget",
      });
      const whole = form.getByRole("group", { name: "Whole instance" });
      await expect(shared).toBeChecked();
      await expect(shared).toHaveAccessibleDescription(
        explanation +
          " Uncheck to set tighter limits for explanations. The shared daily cap still applies.",
      );
      await expect(whole).toHaveCount(0);
      await expect(follow).toBeChecked();
      await expect(picker).toBeDisabled();
      await expect(form.getByLabel("Model", { exact: true })).toBeDisabled();
      await page.setViewportSize({ width, height: 2600 });
      await form.screenshot({
        path: testInfo.outputPath(`inherit-${width}.png`),
      });
      await page.setViewportSize({ width, height: 900 });
      await follow.press("Space");
      await expect(follow).not.toBeChecked();
      await expect(picker).toBeEnabled();
      await picker.scrollIntoViewIfNeeded();
      await picker.click();
      const providers = page.getByRole("listbox");
      await expect(providers.getByRole("option")).toHaveCount(6);
      await providers
        .getByRole("option", { name: "Claude Code", exact: true })
        .click();
      await form.getByLabel("Model", { exact: true }).fill("claude-opus-5-5");
      await expect(
        form.getByRole("checkbox", { name: "Allow subscription requests" }),
      ).not.toBeChecked();
      await expect(
        form.getByRole("checkbox", { name: "Allow initial requests" }),
      ).not.toBeChecked();
      await expect(picker).toHaveAccessibleName("Provider Claude Code");
      const all = form.getByRole("checkbox", { name: "All repositories" });
      await expect(all).not.toBeChecked();
      await all.press("Space");
      await expect(all).toBeChecked();
      await expect(all).toBeFocused();
      const search = form.getByRole("combobox", {
        name: "Search repositories",
      });
      const name = "acme/payments";
      await search.fill("acme");
      const option = form.getByRole("option", { name, exact: true });
      await expect(option).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.setViewportSize({ width, height: 2600 });
      await form.screenshot({
        path: testInfo.outputPath(`repository-picker-${width}.png`),
      });
      await page.setViewportSize({ width, height: 900 });
      if (hasTouch) {
        const target = await option.boundingBox();
        expect(target?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_HEIGHT);
        await option.tap();
      } else {
        await search.fill(name);
        await expect(option).toHaveAttribute("aria-selected", "true");
        await search.press("Enter");
      }
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();
      await expect(form.getByRole("listbox")).toHaveCount(0);
      await form.getByText(name, { exact: true }).click();
      const repository = form.getByRole("group", {
        name,
        exact: true,
      });
      const runs = repository.getByLabel("Runs", { exact: true });
      await runs.fill("3");
      await expect(shared).toBeChecked();
      await expect(form.getByLabel("Cost", { exact: true })).toHaveCount(0);
      await shared.press("Space");
      await expect(shared).toBeFocused();
      await expect(shared).not.toBeChecked();
      await whole.getByLabel("Runs", { exact: true }).fill("5");
      await whole.getByLabel("Tokens", { exact: true }).fill("700000");
      await form
        .getByRole("button", { name: "Apply to all five budgets" })
        .click();
      await expect(form.getByText("All five budgets match.")).toBeVisible();
      await form.getByRole("button", { name: "Advanced limits" }).click();
      const reviewer = form.getByRole("group", { name: "Each caller" });
      await expect(reviewer.getByLabel("Tokens", { exact: true })).toHaveValue(
        "700000",
      );
      await expect(runs).toHaveValue("3");
      await expect(form.getByLabel("Cost", { exact: true })).toHaveCount(0);
      await reviewer.getByLabel("Runs", { exact: true }).fill("2");
      await expectNoSeriousAxeViolations(page, testInfo, "subscription", {
        include: 'form[aria-labelledby]:has(input[value="claude-opus-5-5"])',
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.setViewportSize({ width, height: 4200 });
      await form.screenshot({
        path: testInfo.outputPath(`combined-picker-${width}.png`),
      });
      expect(writes).toEqual([]);
    });
  });
}
