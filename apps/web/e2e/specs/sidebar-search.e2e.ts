import { expect, test, type Page } from "@playwright/test";
import { FIXTURE_ROUTE_REV2 } from "../fixtures/ids";
import { expectNoSeriousAxeViolations } from "../support/axe";
import { gotoSettledBrief } from "../support/page";

const WIDTHS = [
  { name: "desktop", viewport: { width: 1440, height: 1000 } },
  { name: "a phone", viewport: { width: 390, height: 844 } },
];
/** Matches both the fixture's groups and its files. */
const QUERY = "he";
const MISSING = "no such file";

async function openSidebar(page: Page) {
  await page.keyboard.press("s");
  const search = page.getByRole("searchbox", { name: "Search this PR" });
  await expect(search).toBeVisible();
  return search;
}

for (const { name, viewport } of WIDTHS) {
  test(`the sidebar search folds its results on ${name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gotoSettledBrief(page, FIXTURE_ROUTE_REV2);
    const search = await openSidebar(page);
    const sidebar = page.getByTestId("sidebar");
    const groups = sidebar.getByRole("button", { name: /^Change groups/ });
    const files = sidebar.getByRole("button", { name: /^Files/ });
    await expect(groups).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("rest.png") });

    await search.fill(QUERY);
    await expect(groups).toHaveAttribute("aria-expanded", "true");
    await expect(files).toHaveAttribute("aria-expanded", "true");
    await page.screenshot({ path: testInfo.outputPath("results.png") });
    await expectNoSeriousAxeViolations(page, testInfo, `Search on ${name}`);

    await groups.click();
    await expect(groups).toHaveAttribute("aria-expanded", "false");
    await expect(groups).toBeVisible();
    await expect(files).toHaveAttribute("aria-expanded", "true");

    await search.fill(MISSING);
    await expect(
      sidebar.getByText(`Nothing matches “${MISSING}”`),
    ).toBeVisible();
    await expect(files).toHaveCount(0);
  });
}
