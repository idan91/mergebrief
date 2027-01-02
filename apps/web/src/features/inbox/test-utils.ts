import { screen, within } from "@testing-library/react";
import { InboxReviewStates } from "types/inbox";

import type { InboxItem } from "./types";

/** An unread Inbox row of an installed repository; each test names what it changes. */
export function makeItem(overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    repoId: "424242",
    repoSlug: "acme/payments",
    prNumber: 7,
    title: "Retry failed webhook deliveries",
    state: "open",
    draft: false,
    source: "installation",
    installationId: "10",
    viewerIsAuthor: false,
    viewerCanDelete: false,
    viewerCanPush: false,
    generateEveryPush: false,
    reviewState: InboxReviewStates.NEW,
    behind: false,
    unreachable: false,
    ...overrides,
  };
}

/** The toast's shown line, without any spoken-only one after it. */
export function readToastLine(): string | null {
  const [line] = within(screen.getByTestId("inbox-toast")).getAllByRole(
    "status",
  );
  return line?.textContent ?? null;
}

/** A realistic `GET /api/inbox` body, as the route answers it. */
export const wireInboxPageFixture = {
  items: [
    {
      repoId: "424242",
      repoSlug: "o/r",
      prNumber: 7,
      title: "Retry failed webhook deliveries",
      state: "open",
      draft: false,
      source: "installation",
      installationId: "10",
      authorLogin: "mira-k",
      viewerIsAuthor: false,
      viewerCanDelete: false,
      viewerCanPush: false,
      generateEveryPush: false,
      reviewState: "new",
      behind: false,
      unreachable: false,
      generation: { status: "succeeded", updatedAt: "2026-09-20T10:00:00Z" },
      latestBriefAt: "2026-09-20T10:00:00Z",
      githubUpdatedAt: "2026-09-20T09:00:00Z",
      stack: { index: 2, size: 4 },
    },
  ],
  page: 1,
  pageSize: 25,
  total: 1,
  archivedTotal: 0,
  searchMatchTotal: 0,
  archivedSearchMatchTotal: 0,
  heldTotal: 0,
  counts: { new: 1, inProgress: 0, reviewed: 0, updated: 0 },
  viewer: { login: "octocat", avatarUrl: "https://a/1" },
  reachableInstallations: [{ installationId: "10", accountLogin: "acme" }],
  repositories: [{ repoId: "424242", repoSlug: "o/r" }],
  installUrl: "https://github.com/apps/mergebrief/installations/new",
};
