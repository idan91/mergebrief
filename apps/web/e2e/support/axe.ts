import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";

/** The impact levels that fail a run; the rest are logged. */
const BLOCKING_IMPACTS = new Set(["serious", "critical"]);

/** A full-page scan runs past 20s on a two-core CI runner. */
const AXE_SCAN_BUDGET_MS = 30_000;

/** How long a page may take to land its code and finish its entrance fades. */
const SETTLE_BUDGET_MS = 20_000;

const CONTRAST_RULE = "color-contrast";

interface AxeViolation {
  id: string;
  impact?: string | null | undefined;
  help: string;
  nodes: readonly { target: readonly unknown[] }[];
}

function describe(violation: AxeViolation): string {
  const targets = violation.nodes
    .slice(0, 3)
    .map((node) => JSON.stringify(node.target))
    .join(", ");
  return `${violation.impact ?? "unknown"} · ${violation.id} — ${violation.help} (${String(violation.nodes.length)} node(s): ${targets})`;
}

export interface AxeScanOptions {
  /**
   * A selector for the one region to scan: a dialog or a row opened on a page
   * another test already swept whole.
   */
  include?: string;
  /**
   * The scan runs in forced colours, where the browser paints text in the
   * system palette. Chromium reports that palette for `color` but the authored
   * value for `-webkit-text-fill-color`, which axe reads first, so axe sets
   * the theme's text against the system's page and fails text that is painted
   * black on white. Contrast is the system's to hold there, and the scan
   * leaves that one rule out.
   */
  systemPainted?: boolean;
}

/**
 * Run axe-core over the current page state and assert the gate.
 *
 * Serious/critical violations fail the spec with the rule id and the first
 * offending selectors inline, since a bare count is not actionable. The
 * failure is soft, so the steps after a scan still run and report. Moderate
 * and minor ones are attached to the test report instead of thrown.
 *
 * `stateName` names the page state under test (a page can be swept several
 * times) and keys the attachment.
 */
export async function expectNoSeriousAxeViolations(
  page: Page,
  testInfo: TestInfo,
  stateName: string,
  { include, systemPainted = false }: AxeScanOptions = {},
): Promise<void> {
  testInfo.setTimeout(testInfo.timeout + AXE_SCAN_BUDGET_MS + SETTLE_BUDGET_MS);
  await waitForSettledPaint(page, include);
  const whole = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
    "wcag22aa",
  ]);
  const scoped = include === undefined ? whole : whole.include(include);
  const scan = systemPainted ? scoped.disableRules([CONTRAST_RULE]) : scoped;
  const results = await scan.analyze();

  const violations: AxeViolation[] = results.violations;
  const blocking = violations.filter((violation) =>
    BLOCKING_IMPACTS.has(violation.impact ?? ""),
  );
  const advisory = violations.filter(
    (violation) => !BLOCKING_IMPACTS.has(violation.impact ?? ""),
  );

  if (advisory.length > 0) {
    await testInfo.attach(`axe-advisory-${stateName}`, {
      body: advisory.map(describe).join("\n"),
      contentType: "text/plain",
    });
  }

  expect
    .soft(
      blocking.map(describe),
      `serious/critical axe violations on "${stateName}"`,
    )
    .toEqual([]);
}

/**
 * Axe reads contrast through opacity, so it scans only once every loading
 * skeleton has given way to code and every finite animation, such as the
 * code's fade in over its skeleton, has run out.
 */
async function waitForSettledPaint(
  page: Page,
  include?: string,
): Promise<void> {
  await page.waitForFunction(
    (selector) => {
      // Hidden settings tabs can keep a loading skeleton mounted outside a scoped scan.
      const root = selector
        ? document.querySelector(selector)
        : document.documentElement;
      if (!root) {
        return false;
      }
      const busy = "[aria-busy='true']";
      const loading = root.matches(busy) || root.querySelector(busy) !== null;
      const fading = root
        .getAnimations({ subtree: true })
        .some(
          (animation) =>
            animation.playState === "running" &&
            animation.effect?.getTiming().iterations !== Infinity,
        );
      return !loading && !fading;
    },
    include,
    { timeout: SETTLE_BUDGET_MS },
  );
}
