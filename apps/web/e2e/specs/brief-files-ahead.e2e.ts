// The Inbox downloads the Brief page's scripts and styles while it is idle, so
// the first click waits for data alone. Counts requests, never time. Routing a
// request through Playwright turns the browser cache off, so these read and
// block traffic through the protocol instead.
import { expect, test, type CDPSession, type Page } from "@playwright/test";

import { FIXTURE_PR_PATH } from "../fixtures/ids";
import { waitForFirstLoad } from "../support/page";

const BUILT_FILES = "/assets/";
const PAGE_FILE = /\.(js|css)$/;
/** The build names a route's own chunks after its file. */
const BRIEF_ROUTE_CHUNK = "/assets/repos._repoId.pulls";
const BRIEF_ROUTE_FILES = `*${BRIEF_ROUTE_CHUNK}*`;
/** Longer than the downloads take to start once the page has loaded. */
const IDLE_MS = 1000;

interface FileTraffic {
  /** Scripts and styles that reached the network, not the browser's cache. */
  readonly downloaded: string[];
  readonly documents: string[];
  reset(): void;
}

async function watchFiles(
  page: Page,
): Promise<{ session: CDPSession; traffic: FileTraffic }> {
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  const downloaded: string[] = [];
  const documents: string[] = [];
  session.on("Network.responseReceived", ({ response, type }) => {
    const { pathname } = new URL(response.url);
    if (type === "Document") {
      documents.push(pathname);
    }
    const builtFile =
      pathname.startsWith(BUILT_FILES) && PAGE_FILE.test(pathname);
    if (builtFile && !response.fromDiskCache) {
      downloaded.push(pathname);
    }
  });
  const reset = (): void => {
    downloaded.length = 0;
    documents.length = 0;
  };
  return { session, traffic: { downloaded, documents, reset } };
}

async function openIdleInbox(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "load" });
  await waitForFirstLoad(page);
  await page.waitForTimeout(IDLE_MS);
}

async function openBrief(page: Page): Promise<void> {
  await page.locator(`a[href*="${FIXTURE_PR_PATH}"]`).first().click();
  await expect(page.getByTestId("brief-chunk").first()).toBeVisible();
}

function isBriefRouteFile(file: string): boolean {
  return file.startsWith(BRIEF_ROUTE_CHUNK);
}

/** The token worker starts with the page and is not part of its first paint. */
function dropWorker(files: readonly string[]): string[] {
  return files.filter((file) => !file.includes("/worker-"));
}

test("a click on an idle Inbox downloads no script or style", async ({
  page,
}) => {
  const { traffic } = await watchFiles(page);
  await openIdleInbox(page);
  expect(traffic.downloaded.some(isBriefRouteFile)).toBe(true);
  traffic.reset();

  await openBrief(page);

  expect(dropWorker(traffic.downloaded)).toEqual([]);
});

test("a click works in the same document after a download failed", async ({
  page,
}) => {
  const { session, traffic } = await watchFiles(page);
  await session.send("Network.setBlockedURLs", { urls: [BRIEF_ROUTE_FILES] });
  await openIdleInbox(page);
  expect(traffic.downloaded.filter(isBriefRouteFile)).toEqual([]);
  await session.send("Network.setBlockedURLs", { urls: [] });
  traffic.reset();

  await openBrief(page);

  expect(traffic.downloaded.some(isBriefRouteFile)).toBe(true);
  expect(traffic.documents).toEqual([]);
});

test.describe("a browser that asks to save data", () => {
  test.use({ extraHTTPHeaders: { "save-data": "on" } });

  test("downloads no Brief file before the click", async ({ page }) => {
    const { traffic } = await watchFiles(page);
    await openIdleInbox(page);

    expect(traffic.downloaded.length).toBeGreaterThan(0);
    expect(traffic.downloaded.some(isBriefRouteFile)).toBe(false);
  });
});
