// The Inbox page from the store, plus the live stacks the caller reads.
import type { InboxResponse } from "contract";
import {
  createInboxStore,
  type AppDatabase,
  type InboxPage,
  type PullRequestRow,
} from "persistence";
import { shapeViewer } from "../../viewer";
import { INBOX_PAGE_SIZE } from "../../wire-bounds";
import type { InboxPageDeps, InboxPageInput } from "../types";
import { resolveRowPermissions, shapeInboxItem } from "./shape-item";

const INSTALL_URL_PREFIX = "https://github.com/apps/";

/** GitHub's new-installation page for the App, by its URL name. */
function buildInstallUrl(slug: string | undefined): string | null {
  if (slug === undefined) {
    return null;
  }
  return `${INSTALL_URL_PREFIX}${encodeURIComponent(slug)}/installations/new`;
}

function listStoredPage(
  handle: AppDatabase,
  input: InboxPageInput,
): Promise<InboxPage> {
  return createInboxStore(handle).list({
    installationIds: input.installations.map((entry) => entry.installationId),
    allowedRepoIds: input.allowedRepoIds,
    ownerUserId: input.reviewerId,
    reviewerId: input.reviewerId,
    reviewerLogin: input.reviewerLogin,
    filters: input.filters,
    sort: input.sort,
    direction: input.direction,
    layout: input.layout,
    page: input.page,
    pageSize: INBOX_PAGE_SIZE,
  });
}

/** The page's rows as stored, without what `readInboxPage` adds to each. */
export async function readListedRows(
  handle: AppDatabase,
  input: InboxPageInput,
): Promise<readonly PullRequestRow[]> {
  const page = await listStoredPage(handle, input);
  return page.items.map(({ pullRequest }) => pullRequest);
}

export async function readInboxPage(
  deps: InboxPageDeps,
  input: InboxPageInput,
): Promise<InboxResponse> {
  const page = await listStoredPage(deps.handle, input);
  const liveStacks = await deps.readLiveStacks(page.items);

  return {
    items: page.items.map((row) =>
      shapeInboxItem(
        row,
        resolveRowPermissions(row, input),
        liveStacks.get(row.pullRequest.id),
      ),
    ),
    page: page.page,
    pageSize: page.pageSize,
    total: page.total,
    archivedTotal: page.archivedTotal,
    searchMatchTotal: page.searchMatchTotal,
    archivedSearchMatchTotal: page.archivedSearchMatchTotal,
    heldTotal: page.heldTotal,
    counts: page.counts,
    viewer: shapeViewer(input.reviewerId, input.reviewerLogin),
    reachableInstallations: input.installations.map((entry) => ({
      installationId: String(entry.installationId),
      accountLogin: entry.accountLogin,
    })),
    repositories: page.repositories.map((repository) => ({
      repoId: String(repository.repoId),
      repoSlug: repository.repoSlug,
    })),
    installUrl: buildInstallUrl(input.githubAppSlug),
  };
}
