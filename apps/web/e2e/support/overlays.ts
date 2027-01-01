// The overlays the axe sweep opens: each one is reached on a page another
// test already swept whole, and scanned alone. None of them writes to the
// seeded database, so they run with the read-only specs.
import { expect, type Locator, type Page } from "@playwright/test";

import {
  INBOX_INSTALLATIONS,
  INBOX_ROWS,
  MEDIA_PR_NUMBER,
  MEDIA_REPO_ID,
  MEDIA_SOURCE,
  type InboxFixtureRow,
} from "../fixtures/inbox";
import { waitForFirstLoad, waitForShortcutsBound } from "./page";

/** One open overlay the sweep reaches and the region of it axe scans. */
export interface SweptOverlay {
  /** How the overlay reads in a test title. */
  title: string;
  /** Keys the advisory attachment. */
  key: string;
  /** The overlay's own region: the part of the page the scan is held to. */
  include: string;
  /** Opens the overlay and resolves once it is drawn. */
  reach: (page: Page) => Promise<void>;
}

const MENU_SELECTOR = '[role="menu"]';
const LIST_SELECTOR = '[role="listbox"]';
const DIALOG_SELECTOR = '[role="dialog"]';
const SELECTION_BAR_TEST_ID = "selection-header";
const TOAST_TEST_ID = "inbox-toast";

const MEDIA_ROUTE = `/repos/${String(MEDIA_REPO_ID)}/pulls/${String(MEDIA_PR_NUMBER)}?rev=2`;
const MEDIA_PLACEHOLDER =
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"></svg>';
const ARCHIVE_WRITE = /\/api\/repos\/\d+\/pulls\/\d+\/archive$/;
const NO_CONTENT = 204;

const ADMIN_REPO_IDS = new Set(
  INBOX_INSTALLATIONS.flatMap((installation) => installation.repos)
    .filter((repo) => repo.admin === true)
    .map((repo) => repo.id),
);

function findFixtureRow(administered: boolean): InboxFixtureRow {
  const row = INBOX_ROWS.find(
    (candidate) => ADMIN_REPO_IDS.has(candidate.repoId) === administered,
  );
  if (row === undefined) {
    throw new Error("the inbox fixture lost its rows");
  }
  return row;
}

/** A row the viewer administers: its menu carries Delete and the attachment purge. */
const ADMIN_ROW = findFixtureRow(true);
/** A row the viewer does not administer: ticked beside the other, the bar says it cannot be deleted. */
const OTHER_ROW = findFixtureRow(false);

function findRow(page: Page, row: InboxFixtureRow): Locator {
  return page.getByTestId("inbox-row").filter({ hasText: row.title });
}

async function gotoInbox(page: Page): Promise<void> {
  await page.goto("/");
  // The rows' actions answer only once the first-load fade has settled.
  await waitForFirstLoad(page);
}

async function openRowMenu(page: Page, row: InboxFixtureRow): Promise<void> {
  const target = findRow(page, row);
  await target.hover();
  const more = target.getByRole("button", { name: "More actions" });
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menu")).toBeVisible();
}

const ROW_MENU: SweptOverlay = {
  title: "an Inbox row's menu",
  key: "overlay-row-menu",
  include: MENU_SELECTOR,
  reach: async (page) => {
    await gotoInbox(page);
    await openRowMenu(page, ADMIN_ROW);
  },
};

const ACCOUNT_MENU: SweptOverlay = {
  title: "the account menu",
  key: "overlay-account-menu",
  include: MENU_SELECTOR,
  reach: async (page) => {
    await gotoInbox(page);
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await expect(page.getByRole("menu")).toBeVisible();
  },
};

const FILTER_MENU: SweptOverlay = {
  title: "the More filters menu",
  key: "overlay-filter-menu",
  include: LIST_SELECTOR,
  reach: async (page) => {
    await gotoInbox(page);
    await page
      .getByRole("button", { name: "More filters", exact: true })
      .click();
    await expect(page.getByRole("option", { name: "Archived" })).toBeVisible();
  },
};

const SORT_MENU: SweptOverlay = {
  title: "the Sort menu",
  key: "overlay-sort-menu",
  include: LIST_SELECTOR,
  reach: async (page) => {
    await gotoInbox(page);
    await page.getByRole("button", { name: "Sort Updated" }).click();
    await expect(page.getByRole("option", { name: "Created" })).toBeVisible();
  },
};

const DELETE_DIALOG: SweptOverlay = {
  title: "the Delete dialog",
  key: "overlay-delete-dialog",
  include: DIALOG_SELECTOR,
  reach: async (page) => {
    await gotoInbox(page);
    await openRowMenu(page, ADMIN_ROW);
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("heading", { level: 2, name: /^Delete briefs for #/ }),
    ).toBeVisible();
  },
};

const PURGE_DIALOG: SweptOverlay = {
  title: "the attachment branch Delete dialog",
  key: "overlay-purge-dialog",
  include: DIALOG_SELECTOR,
  reach: async (page) => {
    await gotoInbox(page);
    await openRowMenu(page, ADMIN_ROW);
    await page
      .getByRole("menuitem", { name: "Delete attachment branch" })
      .click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("heading", { name: /^Delete the attachment branch of / }),
    ).toBeVisible();
  },
};

const SELECTION_BAR: SweptOverlay = {
  title: "the selection bar with rows ticked",
  key: "overlay-selection-bar",
  include: `[data-testid="${SELECTION_BAR_TEST_ID}"]`,
  reach: async (page) => {
    await gotoInbox(page);
    // The input is visually replaced by a drawn box: a click lands on its label.
    await findRow(page, ADMIN_ROW).locator("label").click();
    await findRow(page, OTHER_ROW).locator("label").click();
    await expect(
      page.getByTestId(SELECTION_BAR_TEST_ID).getByText("2 selected"),
    ).toBeVisible();
  },
};

const TOAST: SweptOverlay = {
  title: "the Inbox toast with its Undo",
  key: "overlay-toast",
  include: `[data-testid="${TOAST_TEST_ID}"]`,
  reach: async (page) => {
    // Answered here, never saved: other specs count this row.
    await page.route(
      (url) => ARCHIVE_WRITE.test(url.pathname),
      (route) => route.fulfill({ status: NO_CONTENT }),
    );
    await gotoInbox(page);
    await openRowMenu(page, ADMIN_ROW);
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const toast = page.getByTestId(TOAST_TEST_ID);
    await expect(toast).toContainText("Archived");
    // Focus inside the toast holds it on screen for the length of the scan.
    await toast.getByRole("button", { name: "Undo" }).focus();
  },
};

const LIGHTBOX: SweptOverlay = {
  title: "the media lightbox",
  key: "overlay-lightbox",
  include: DIALOG_SELECTOR,
  reach: async (page) => {
    await page.route(`${MEDIA_SOURCE}/*.png`, (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: MEDIA_PLACEHOLDER }),
    );
    await page.goto(MEDIA_ROUTE);
    await waitForShortcutsBound(page);
    await page.getByTestId("media-strip").getByRole("button").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
  },
};

export const OVERLAY_SWEEP: readonly SweptOverlay[] = [
  ROW_MENU,
  ACCOUNT_MENU,
  FILTER_MENU,
  SORT_MENU,
  DELETE_DIALOG,
  PURGE_DIALOG,
  SELECTION_BAR,
  TOAST,
  LIGHTBOX,
];
