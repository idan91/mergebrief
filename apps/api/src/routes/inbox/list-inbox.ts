import type { InboxResponse } from "contract";
import type { RepositoryRef } from "github";
import type {
  InboxFilters,
  InstallationId,
  PullRequestRow,
  RepoId,
} from "persistence";
import { InboxLiveReads } from "types/inbox";
import type { Mutable, Result } from "types/utils";
import type { RequestGitHub } from "../../access/reviewer-binding";
import type { AllowedRepo } from "../installation-resolver";
import { listsDueRow, readInboxRowsLive } from "../live-read";
import type {
  InboxReadSources,
  InboxListedRowsReader,
  LiveReadOutcome,
} from "../live-read/types";
import { INBOX_LIVE_BUDGET_MS } from "./consts";
import { readInboxPage, readListedRows } from "./logic/inbox-page";
import { readLiveStacks } from "./logic/live-stacks";
import { readStoredPage } from "./logic/stored-page";
import type { InboxQuery } from "./schemas";
import type { InboxPageInput, ListInboxDeps, ListInboxFailure } from "./types";

/** The repositories whose walk answer grants the viewer `permission`. */
function collectRepoIdsWith(
  allowed: ReadonlyMap<RepoId, AllowedRepo>,
  permission: "viewerIsAdmin" | "viewerCanPush",
): ReadonlySet<RepoId> {
  const granted = new Set<RepoId>();
  for (const [repoId, repo] of allowed) {
    if (repo[permission]) {
      granted.add(repoId);
    }
  }
  return granted;
}

/** The viewer's readable repositories, grouped by the installation holding each. */
function groupReposByInstallation(
  allowed: ReadonlyMap<RepoId, AllowedRepo>,
): ReadonlyMap<InstallationId, RepoId[]> {
  const grouped = new Map<InstallationId, RepoId[]>();
  for (const [repoId, repo] of allowed) {
    const repoIds = grouped.get(repo.installationId) ?? [];
    repoIds.push(repoId);
    grouped.set(repo.installationId, repoIds);
  }
  return grouped;
}

/** What the live read left of the Inbox's ceiling for the open lists. */
function readRemainingBudget(startedAt: number): number {
  const spentMs = Date.now() - startedAt;
  return Math.max(0, INBOX_LIVE_BUDGET_MS - spentMs);
}

/** The caller's filters only narrow the reach the store is handed. */
function shapeFilters(query: InboxQuery): InboxFilters {
  const filters: Mutable<InboxFilters> = {
    statuses: query.state,
    author: query.author,
    archived: query.archived,
  };
  if (query.repo !== undefined) {
    filters.repoIds = query.repo;
  }
  if (query.review !== undefined) {
    filters.reviewStates = query.review;
  }
  if (query.installation !== undefined) {
    filters.installationIds = query.installation;
  }
  if (query.q !== undefined) {
    filters.searchText = query.q;
  }
  if (query.generation !== undefined) {
    filters.generation = query.generation;
  }
  return filters;
}

interface InboxRequest {
  readonly request: RequestGitHub;
  /** The two reads the list cannot do without; they may give up early. */
  readonly accessReads: RequestGitHub;
}

/**
 * The one list across every installation the viewer reaches plus their own
 * url rows. The row set is the viewer's readable repositories, the same
 * installation-and-user intersection the per-repo gate proves, never the
 * installation alone: a private repository they cannot read must not list
 * its pull requests.
 */
export async function listInbox(
  deps: ListInboxDeps,
  { request, accessReads }: InboxRequest,
  query: InboxQuery,
): Promise<Result<InboxResponse, ListInboxFailure>> {
  const reachable = await deps.installations.resolve(accessReads);
  if (!reachable.ok) {
    return reachable;
  }
  const allowed = await deps.repos.listAllowedRepos(accessReads, deps.log);
  if (!allowed.ok) {
    return allowed;
  }
  const session = allowed.value.session;

  const { handle, findOperatorReader, log } = deps;
  const { github } = request;
  const readerId = session.reviewerId;
  const repoNames = allowed.value.allowed;
  const sources: InboxReadSources = {
    ownerUserId: readerId,
    reposByInstallation: groupReposByInstallation(repoNames),
  };
  const pageInput: InboxPageInput = {
    installations: reachable.value.installations,
    allowedRepoIds: [...repoNames.keys()],
    adminRepoIds: collectRepoIdsWith(repoNames, "viewerIsAdmin"),
    pushRepoIds: collectRepoIdsWith(repoNames, "viewerCanPush"),
    reviewerId: readerId,
    reviewerLogin: session.reviewerLogin,
    filters: shapeFilters(query),
    sort: query.sort,
    direction: query.direction,
    layout: query.layout,
    page: query.page,
    githubAppSlug: deps.githubAppSlug,
  };
  function readRowsLive(
    readListed: InboxListedRowsReader,
  ): Promise<LiveReadOutcome> {
    return readInboxRowsLive(
      { handle, github, readerId, findOperatorReader, log },
      sources,
      readListed,
    );
  }
  function startRowsRead(listedRows: readonly PullRequestRow[]): void {
    readRowsLive(() => Promise.resolve(listedRows)).catch((error: unknown) => {
      log.warn("background live read failed", { err: error });
    });
  }
  if (query.liveRead === InboxLiveReads.BACKGROUND) {
    const { sessionTokenHash } = session;
    const { openPullsCache } = deps;
    const stored = await readStoredPage(
      { handle, openPullsCache },
      { pageInput, sources, sessionTokenHash, repoNames, startRowsRead },
    );
    if (stored !== undefined) {
      return { ok: true, value: stored };
    }
  }

  // Rows are read live first, under the ceiling: the viewer's own url rows,
  // where the operator may answer for a brief generated through it, and each
  // installation's rows in the repositories the viewer can read, a backstop
  // for a missed webhook. A failure serves the stored rows.
  const startedAt = Date.now();
  const rowsRead = await readRowsLive(() => readListedRows(handle, pageInput));

  const stacksDeps = {
    listOpenPulls: (target: RepositoryRef) =>
      github.forRepo(target).listOpenPullRequests(),
    openPullsCache: deps.openPullsCache,
    log,
  };
  let rowUnchecked = false;
  const page = await readInboxPage(
    {
      handle,
      readLiveStacks: (rows) => {
        rowUnchecked = listsDueRow(rows, new Date(startedAt));
        return readLiveStacks(stacksDeps, {
          sessionTokenHash: session.sessionTokenHash,
          rows,
          repoNames,
          budgetMs: readRemainingBudget(startedAt),
        });
      },
    },
    pageInput,
  );
  const leftRowsOut = rowsRead.failed || rowsRead.timedOut || rowsRead.deferred;
  if (leftRowsOut && rowUnchecked) {
    return { ok: true, value: { ...page, liveReadMissed: true } };
  }
  return { ok: true, value: page };
}
