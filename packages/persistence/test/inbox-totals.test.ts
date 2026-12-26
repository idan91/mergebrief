// The Inbox totals against the rows themselves: a fixed spread of filter
// combinations over one mixed history, recounted here from the rows the list
// returns. The totals and the rows come from separate statements, so a rule
// that drifts in one shows up against the other.
import {
  InboxArchivedFilters,
  InboxAuthorFilters,
  InboxGenerationFilters,
  InboxReviewStates,
  InboxStatuses,
  PrStates,
  type InboxArchivedFilter,
  type InboxReviewState,
  type InboxStatus,
} from "types";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createInboxStore,
  type InboxFilters,
  type InboxPage,
  type InboxRow,
} from "../src/index";
import {
  isInstallationId,
  isRepoId,
  isReviewerId,
  type RepoId,
  type ReviewerId,
} from "../src/types";
import {
  DEFAULT_INBOX_FILTERS,
  brandWith,
  makeInboxListInput,
  registerSharedPglite,
  type InboxReach,
} from "./helpers";

const shared = registerSharedPglite();

const VIEWER: ReviewerId = brandWith(isReviewerId, 501n);
const REPOS: readonly RepoId[] = [100n, 101n, 102n].map((id) =>
  brandWith(isRepoId, id),
);
const REACH: InboxReach = {
  installationIds: [brandWith(isInstallationId, 10n)],
  allowedRepoIds: REPOS,
  ownerUserId: VIEWER,
  reviewerId: VIEWER,
};
const EVERY_ROW = 1000;
const SEEDED_ROWS = 132;
/** Shares no factor with the number of choices of any filter, so every choice still meets the others. */
const COMBINATION_STRIDE = 5;
const SEARCH_TEXT = "parser";

/** Each fact follows its own modulus of the row number, so together they meet in every mix. */
const HISTORY = `
  insert into pull_request (installation_id, owner_user_id, source, repo_id, pr_number, repo_slug, title, state, closed_at, draft, author_login, github_updated_at, github_read_at, github_head_sha)
  select
    case when n % 11 > 0 then 10 end, case when n % 11 = 0 then ${VIEWER} end,
    case when n % 11 > 0 then 'installation' else 'url' end,
    100 + n % 3,
    case when n % 22 = 0 then n - 3 else n end,
    case when n % 17 = 0 then null when n % 3 = 1 and n % 2 = 0 then 'org/renamed' else 'org/repo-' || n % 3 end,
    case when n % 4 = 0 then 'Fix the parser' else 'Tidy up' end,
    (array['open', 'open', 'open', 'merged', 'closed'])[1 + n % 5],
    case when n % 5 > 2 then now() end,
    n % 7 = 0,
    case when n % 13 = 0 then null when n % 6 = 0 then 'octocat' else 'someone' end,
    timestamptz '2026-09-01' + (n * 37 % 211) * interval '1 hour',
    case when n % 9 = 0 then timestamptz '2026-09-01' + (n * 53 % 211) * interval '1 hour' end,
    'head-2'
  from generate_series(1, ${SEEDED_ROWS}) n;
  insert into brief (installation_id, pull_request_id, base_sha, head_sha, head_index, commit_count, provider, model, effort, body, body_version, used_group_ids, opens_at)
  select installation_id, id, 'base', 'head-' || head, head, 1, 'stub', 'stub', 'low', '{}', 1, '{}',
    case when head = 2 and id % 19 < 6 then now() + (id % 19 - 3) * interval '1 day' end
  from pull_request cross join generate_series(1, 2) head where id % 10 > 0;
  insert into review_session (brief_id, reviewer_id)
  select id, ${VIEWER} from brief where pull_request_id % 4 = 1;
  insert into checkpoint (installation_id, pull_request_id, reviewer_id, reviewer_login, last_submitted_sha, submitted_at)
  select installation_id, id, ${VIEWER}, 'octocat', 'head-' || 1 + id % 2, now() from pull_request where id % 8 in (2, 3);
  insert into inbox_archive (installation_id, pull_request_id, reviewer_id, head_sha)
  select installation_id, id, ${VIEWER}, case when id % 10 > 0 then 'head-' || 1 + id % 2 end from pull_request where id % 14 < 5;
  insert into generation (installation_id, pull_request_id, kind, head_sha, status, unmet_conditions)
  select installation_id, id, 'brief', 'head-2', 'held', '[{"kind":"ready-for-review","setBy":"instance"}]' from pull_request where id % 3 = 0;
`;

interface ViewableRow extends InboxRow {
  readonly archived: boolean;
  readonly held: boolean;
}

function list(filters: Partial<InboxFilters>): Promise<InboxPage> {
  return createInboxStore(shared.handle).list({
    ...makeInboxListInput(REACH),
    reviewerLogin: "octocat",
    filters: { ...DEFAULT_INBOX_FILTERS, ...filters },
    pageSize: EVERY_ROW,
  });
}

/** Every viewable row of both views, read from the list alone. */
async function readViewableRows(): Promise<ViewableRow[]> {
  const rows: ViewableRow[] = [];
  for (const archived of Object.values(InboxArchivedFilters)) {
    const page = await list({ statuses: [], archived });
    const held = await list({
      statuses: [],
      archived,
      generation: InboxGenerationFilters.HELD,
    });
    const heldIds = new Set(held.items.map((item) => item.pullRequest.id));
    for (const item of page.items) {
      rows.push({
        ...item,
        archived: archived === InboxArchivedFilters.ONLY,
        held: heldIds.has(item.pullRequest.id),
      });
    }
  }
  return rows;
}

function readStatus({ pullRequest }: ViewableRow): InboxStatus {
  if (pullRequest.state === PrStates.MERGED) {
    return InboxStatuses.MERGED;
  }
  if (pullRequest.state === PrStates.CLOSED) {
    return InboxStatuses.CLOSED;
  }
  return pullRequest.draft ? InboxStatuses.DRAFT : InboxStatuses.OPEN;
}

function isParserRow(row: ViewableRow): boolean {
  return row.pullRequest.title?.includes(SEARCH_TEXT) ?? false;
}

/** Whether the row passes every filter but the view and the generation. */
function passesFilters(row: ViewableRow, filters: InboxFilters): boolean {
  const { statuses, author, reviewStates, repoIds, searchText } = filters;
  const byStatus = statuses.length === 0 || statuses.includes(readStatus(row));
  const byAuthor =
    author === InboxAuthorFilters.ALL ||
    row.viewerIsAuthor === (author === InboxAuthorFilters.MINE);
  const byState =
    reviewStates === undefined ||
    (row.reviewState !== null && reviewStates.includes(row.reviewState));
  const byRepo =
    repoIds === undefined || repoIds.includes(row.pullRequest.repoId);
  const bySearch = searchText === undefined || isParserRow(row);
  return byStatus && byAuthor && byState && byRepo && bySearch;
}

function readNamedAt({ pullRequest }: ViewableRow): number {
  return Math.max(
    pullRequest.githubUpdatedAt?.getTime() ?? 0,
    pullRequest.githubReadAt?.getTime() ?? 0,
  );
}

/** The repositories the view names, each under the name of its newest named row. */
function listRepositories(
  rows: readonly ViewableRow[],
  showsArchived: boolean,
): InboxPage["repositories"] {
  return REPOS.filter((repoId) =>
    rows.some(
      (row) =>
        row.pullRequest.repoId === repoId && row.archived === showsArchived,
    ),
  )
    .map((repoId) => {
      const [newest] = rows
        .filter(
          ({ pullRequest }) =>
            pullRequest.repoId === repoId && pullRequest.repoSlug !== null,
        )
        .toSorted((first, second) => readNamedAt(second) - readNamedAt(first));
      return { repoId, repoSlug: newest?.pullRequest.repoSlug ?? null };
    })
    .toSorted((first, second) =>
      String(first.repoSlug).localeCompare(String(second.repoSlug)),
    );
}

function countRows(
  rows: readonly ViewableRow[],
  filters: InboxFilters,
): Omit<InboxPage, "items" | "page" | "pageSize"> {
  const showsArchived = filters.archived === InboxArchivedFilters.ONLY;
  const inView = rows.filter(
    (row) => row.archived === showsArchived && passesFilters(row, filters),
  );
  const held = inView.filter((row) => row.held);
  const found =
    filters.searchText === undefined ? [] : rows.filter(isParserRow);
  const countState = (state: InboxReviewState): number =>
    rows.filter(
      (row) =>
        !row.archived &&
        readStatus(row) === InboxStatuses.OPEN &&
        row.reviewState === state,
    ).length;
  return {
    total: filters.generation === undefined ? inView.length : held.length,
    heldTotal: held.length,
    archivedTotal: rows.filter((row) => row.archived).length,
    searchMatchTotal: found.length,
    archivedSearchMatchTotal: found.filter((row) => row.archived).length,
    counts: {
      new: countState(InboxReviewStates.NEW),
      inProgress: countState(InboxReviewStates.IN_PROGRESS),
      reviewed: countState(InboxReviewStates.REVIEWED),
      updated: countState(InboxReviewStates.UPDATED),
    },
    repositories: listRepositories(rows, showsArchived),
  };
}

/** Every `COMBINATION_STRIDE`th combination of the filters over one view. */
function listFilters(archived: InboxArchivedFilter): InboxFilters[] {
  const statusChoices: InboxStatus[][] = [
    [],
    [InboxStatuses.OPEN],
    [InboxStatuses.DRAFT, InboxStatuses.CLOSED],
    [InboxStatuses.MERGED],
  ];
  const narrowings: Partial<InboxFilters>[] = [
    {},
    { searchText: SEARCH_TEXT },
    { repoIds: REPOS.slice(0, 1) },
    { reviewStates: [InboxReviewStates.NEW, InboxReviewStates.UPDATED] },
    { generation: InboxGenerationFilters.HELD },
    {
      searchText: SEARCH_TEXT,
      reviewStates: [InboxReviewStates.REVIEWED, InboxReviewStates.IN_PROGRESS],
      generation: InboxGenerationFilters.HELD,
    },
  ];
  const combinations = statusChoices.flatMap((statuses) =>
    Object.values(InboxAuthorFilters).flatMap((author) =>
      narrowings.map((narrowing) => ({
        statuses,
        author,
        archived,
        ...narrowing,
      })),
    ),
  );
  return combinations.filter((_, index) => index % COMBINATION_STRIDE === 0);
}

describe("createInboxStore.list, the totals against the rows", () => {
  beforeEach(async () => {
    await shared.client.exec(HISTORY);
  });

  it.each(Object.values(InboxArchivedFilters))(
    "counts what the rows say, archived: %s",
    async (archived) => {
      const rows = await readViewableRows();

      for (const filters of listFilters(archived)) {
        const page = await list(filters);

        expect({ filters, ...page }).toEqual({
          filters,
          items: page.items,
          page: page.page,
          pageSize: page.pageSize,
          ...countRows(rows, filters),
        });
      }
    },
  );

  it("covers every state, both views, held rows and shadowed ones", async () => {
    const rows = await readViewableRows();

    const totals = countRows(rows, {
      ...DEFAULT_INBOX_FILTERS,
      searchText: SEARCH_TEXT,
    });

    expect(rows.length).toBeLessThan(SEEDED_ROWS);
    expect(Object.values(totals.counts)).not.toContain(0);
    expect(totals.archivedSearchMatchTotal).toBeGreaterThan(0);
    expect(totals.heldTotal).toBeGreaterThan(0);
    expect(totals.repositories).toHaveLength(REPOS.length);
  });
});
