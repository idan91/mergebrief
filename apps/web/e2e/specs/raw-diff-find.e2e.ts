// A find the page gets no key for opens a file's closed panel on its plain
// text, and the table then replaces that text. The match must stay where the
// browser put it. The find bar is out of reach here, so a text fragment stands
// in: it opens the panel the same way, and with reduced motion it also scrolls
// to the match before the panel reports that it opened.
import { expect, type Page, test } from "@playwright/test";

import {
  FIXTURE_REV1_HEAD,
  FIXTURE_REV2_HEAD,
  FIXTURE_ROUTE_REV2,
} from "../fixtures/ids";
import { gotoSettledBrief } from "../support/page";

const CHANGES = `${FIXTURE_ROUTE_REV2}&view=changes&compare=previous-brief`;
const FILE_COUNT = 6;
const HUNKS_PER_FILE = 8;
const LINES_PER_HUNK = 25;
const HUNK_SPACING = 100;
const MATCH = "findMeInTheFourthFile";
const MATCH_FILE = 3;
const MATCH_HUNK = 5;
const MATCH_LINE = 12;
const LONG_LINE =
  "const value = readSomething(input, options, fallback) ?? computeDefault(input, { retries: 3 });";
/** How far from the middle a match may land: about one line of code. */
const LINE_TOLERANCE_PX = 24;

function makeSpanFile(file: number): string {
  const lines = [
    `diff --git a/src/f${String(file)}.ts b/src/f${String(file)}.ts`,
    `--- a/src/f${String(file)}.ts`,
    `+++ b/src/f${String(file)}.ts`,
  ];
  for (let hunk = 0; hunk < HUNKS_PER_FILE; hunk += 1) {
    const start = String(hunk * HUNK_SPACING + 1);
    lines.push(`@@ -${start},0 +${start},${String(LINES_PER_HUNK)} @@`);
    for (let line = 0; line < LINES_PER_HUNK; line += 1) {
      const matches =
        file === MATCH_FILE && hunk === MATCH_HUNK && line === MATCH_LINE;
      lines.push(matches ? `+${MATCH}();` : `+${LONG_LINE}`);
    }
  }
  return lines.join("\n");
}

async function openRawDiff(page: Page): Promise<void> {
  const span = Array.from({ length: FILE_COUNT }, (_, file) =>
    makeSpanFile(file),
  ).join("\n");
  await page.route(
    (url) =>
      url.searchParams.get("base") === FIXTURE_REV1_HEAD &&
      url.searchParams.get("head") === FIXTURE_REV2_HEAD,
    (route) => route.fulfill({ contentType: "text/plain", body: span }),
  );
  await gotoSettledBrief(page, CHANGES);
  await page.getByRole("button", { name: "Raw diff" }).click();
  await expect(page.locator("details")).toHaveCount(FILE_COUNT);
}

for (const width of [390, 1280]) {
  test(`a find without a key keeps its match on screen at ${String(width)}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openRawDiff(page);
    await expect(page.locator("details table")).toHaveCount(0);

    await page.evaluate((text) => {
      window.location.hash = `#:~:text=${text}`;
    }, MATCH);

    const row = page.locator("details[open] tr", { hasText: MATCH });
    await expect(row).toHaveCount(1);
    await expect(page.locator("details table")).toHaveCount(FILE_COUNT);
    await expect
      .poll(() =>
        row.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const middle = (box.top + box.bottom) / 2;
          return Math.abs(middle - window.innerHeight / 2);
        }),
      )
      .toBeLessThan(LINE_TOLERANCE_PX);
  });
}
