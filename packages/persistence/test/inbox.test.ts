// The Inbox list over a two-installation fixture plus the viewer's own url
// rows: every review state, the fold under both sorts, the shadowed url
// row, each filter, and a page past the end.
import { sql } from "drizzle-orm";
import {
  InboxArchivedFilters,
  InboxAuthorFilters,
  InboxGenerationFilters,
  InboxReviewStates,
  InboxSorts,
  InboxStatuses,
  type InboxReviewState,
  type InboxSort,
  InboxLayouts,
  InboxSortDirections,
  GenerationStatuses,
  type GenerationStatus,
  type Mutable,
  PrStates,
} from "types";
import { describe, expect, it } from "vitest";
import {
  createArtifactStore,
  createInboxStore,
  createTenantRepository,
  isOwnerContext,
  type InboxFilters,
  type InboxListInput,
  type PullRequestLifecycle,
  type PullRequestUpsertInput,
  type ScopeContext,
} from "../src/index";
import { internal } from "../src/db/handle";
import { brief } from "../src/schema/brief";
import { generation } from "../src/schema/generation";
import { reviewSubmittedReview } from "../src/schema/review-submitted-review";
import {
  GenerationKinds,
  isBriefRowId,
  isInstallationId,
  isRepoId,
  isReviewerId,
  type BriefRowId,
  type InstallationId,
  type PullRequestRowId,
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
import { STORED_BODY_VERSION } from "brief-core/artifact";

const shared = registerSharedPglite();

const ACME: InstallationId = brandWith(isInstallationId, 10n);
const OCTO: InstallationId = brandWith(isInstallationId, 20n);
const VIEWER: ReviewerId = brandWith(isReviewerId, 501n);
const OTHER: ReviewerId = brandWith(isReviewerId, 502n);
const VIEWER_LOGIN = "octocat";
const REPO_A: RepoId = brandWith(isRepoId, 100n);
const REPO_B: RepoId = brandWith(isRepoId, 200n);

const CTX_ACME: ScopeContext = { installationId: ACME };
const CTX_OCTO: ScopeContext = { installationId: OCTO };
const CTX_OWNER: ScopeContext = { ownerUserId: VIEWER };
const EARLIER = new Date("2026-09-01T00:00:00Z");
const LATER = new Date("2026-09-02T00:00:00Z");

interface SeedRow {
  readonly ctx: ScopeContext;
  readonly repoId: RepoId;
  readonly prNumber: number;
  readonly author?: string;
  readonly draft?: boolean;
  readonly lifecycle?: PullRequestLifecycle;
  readonly updatedAt?: Date;
  readonly createdAt?: Date;
  readonly githubHeadSha?: string;
}

async function seedRow(seed: SeedRow): Promise<PullRequestRowId> {
  const lifecycle: PullRequestLifecycle = seed.lifecycle ?? {
    state: PrStates.OPEN,
  };
  const input: Mutable<PullRequestUpsertInput> = {
    repoId: seed.repoId,
    prNumber: seed.prNumber,
    repoSlug: `org/repo-${seed.repoId}`,
    title: `PR ${seed.prNumber}`,
    authorLogin: seed.author ?? "someone",
    draft: seed.draft ?? false,
    githubUpdatedAt: seed.updatedAt ?? new Date("2026-09-01T00:00:00Z"),
    ...lifecycle,
  };
  if (seed.createdAt !== undefined) {
    input.githubCreatedAt = seed.createdAt;
  }
  const pullRequests = createTenantRepository(
    shared.handle,
    seed.ctx,
  ).pullRequests;
  const row = await pullRequests.upsert(input);
  if (seed.githubHeadSha !== undefined) {
    await internal(shared.handle).execute(
      sql`update pull_request set github_head_sha = ${seed.githubHeadSha} where id = ${row.id}`,
    );
  }
  return row.id;
}

async function seedBrief(
  ctx: ScopeContext,
  pullRequestId: PullRequestRowId,
  headSha: string,
  createdAt?: Date,
  baseSha = "base",
): Promise<BriefRowId> {
  const store = createArtifactStore(shared.handle, ctx);
  const prior = await store.briefs.listForPullRequest(pullRequestId);
  const headIndex = (prior.at(-1)?.headIndex ?? 0) + 1;
  const written = await store.briefs.write({
    pullRequestId,
    baseSha,
    headSha,
    headIndex,
    commitCount: 1,
    provider: "stub",
    model: "stub",
    effort: "low",
    bodyVersion: STORED_BODY_VERSION,
    body: JSON.stringify({ changeGroups: [], chunks: [] }),
    usedGroupIds: [],
  });
  if (createdAt !== undefined) {
    await internal(shared.handle)
      .update(brief)
      .set({ createdAt })
      .where(sql`${brief.id} = ${written.id}`);
  }
  return brandWith(isBriefRowId, written.id);
}

async function openSession(
  ctx: ScopeContext,
  briefId: BriefRowId,
  reviewerId: ReviewerId,
  submit = false,
): Promise<void> {
  const sessions = createTenantRepository(shared.handle, ctx).reviewSessions;
  const key = { briefId, reviewerId };
  const published = submit
    ? { draftIds: [], githubReviewId: 77n }
    : { draftIds: [] };
  const result = await sessions.recordPublishedDrafts(key, published);
  if (!result.ok) {
    throw new Error(`session seed failed: ${result.error.code}`);
  }
}

async function seedCheckpoint(
  ctx: ScopeContext,
  pullRequestId: PullRequestRowId,
  reviewerId: ReviewerId,
  lastSubmittedSha: string,
  submittedAt = EARLIER,
): Promise<void> {
  await createTenantRepository(shared.handle, ctx).checkpoints.upsertOnSubmit({
    pullRequestId,
    reviewerId,
    reviewerLogin: "reviewer",
    lastSubmittedSha,
    submittedAt,
  });
}

async function stampSubmittedReviews(createdAt: Date): Promise<void> {
  await internal(shared.handle)
    .update(reviewSubmittedReview)
    .set({ createdAt });
}

const HELD_CONDITIONS = JSON.stringify([
  { kind: "ready-for-review", setBy: "instance" },
]);

/** One brief-kind projection row; a later trigger time makes it the head the row shows. */
async function seedGeneration(
  ctx: ScopeContext,
  pullRequestId: PullRequestRowId,
  headSha: string,
  status: GenerationStatus,
  triggeredAt = EARLIER,
): Promise<void> {
  const held = status === GenerationStatuses.HELD;
  await internal(shared.handle)
    .insert(generation)
    .values({
      installationId: isOwnerContext(ctx) ? null : ctx.installationId,
      pullRequestId,
      kind: GenerationKinds.BRIEF,
      headSha,
      baselineSha: null,
      status,
      unmetConditions: held ? HELD_CONDITIONS : null,
      triggeredAt,
    });
}

const DEFAULT_FILTERS = DEFAULT_INBOX_FILTERS;
const ARCHIVED_ONLY: InboxFilters = {
  ...DEFAULT_FILTERS,
  archived: InboxArchivedFilters.ONLY,
};

const HELD_ONLY: InboxFilters = {
  ...DEFAULT_FILTERS,
  generation: InboxGenerationFilters.HELD,
};

const REACH: InboxReach = {
  installationIds: [ACME, OCTO],
  allowedRepoIds: [REPO_A, REPO_B],
  ownerUserId: VIEWER,
  reviewerId: VIEWER,
};

function makeListInput(overrides?: Partial<InboxListInput>): InboxListInput {
  return makeInboxListInput(REACH, {
    reviewerLogin: VIEWER_LOGIN,
    ...overrides,
  });
}

async function listNumbers(
  overrides?: Partial<InboxListInput>,
): Promise<number[]> {
  const page = await createInboxStore(shared.handle).list(
    makeListInput(overrides),
  );
  return page.items.map((item) => item.pullRequest.prNumber);
}

describe("createInboxStore.list, review state", () => {
  it("derives every state against the latest brief", async () => {
    const fresh = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, fresh, "h1");
    const begun = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
    });
    await openSession(CTX_ACME, await seedBrief(CTX_ACME, begun, "h2"), VIEWER);
    const done = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 3,
    });
    await seedBrief(CTX_ACME, done, "h3");
    await seedCheckpoint(CTX_ACME, done, VIEWER, "h3");
    const moved = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 4,
    });
    await seedBrief(CTX_OCTO, moved, "h4a", new Date("2026-08-01T00:00:00Z"));
    await seedCheckpoint(CTX_OCTO, moved, VIEWER, "h4a");
    await seedBrief(CTX_OCTO, moved, "h4b", new Date("2026-08-02T00:00:00Z"));
    const mine = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 5,
      author: VIEWER_LOGIN,
    });
    await seedBrief(CTX_OCTO, mine, "h5");
    const someoneElse = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 6,
    });
    await seedBrief(CTX_OCTO, someoneElse, "h6");
    await seedCheckpoint(CTX_OCTO, someoneElse, OTHER, "h6");
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 7 });
    const reviewedTwice = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 8,
    });
    await seedBrief(
      CTX_OCTO,
      reviewedTwice,
      "h8a",
      new Date("2026-08-01T00:00:00Z"),
    );
    await seedBrief(
      CTX_OCTO,
      reviewedTwice,
      "h8b",
      new Date("2026-08-02T00:00:00Z"),
    );
    await seedCheckpoint(CTX_OCTO, reviewedTwice, VIEWER, "h8b");
    const movedAndBegun = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 9,
    });
    await seedBrief(
      CTX_OCTO,
      movedAndBegun,
      "h9a",
      new Date("2026-08-01T00:00:00Z"),
    );
    await seedCheckpoint(CTX_OCTO, movedAndBegun, VIEWER, "h9a");
    await openSession(
      CTX_OCTO,
      await seedBrief(
        CTX_OCTO,
        movedAndBegun,
        "h9b",
        new Date("2026-08-02T00:00:00Z"),
      ),
      VIEWER,
    );
    const pasted = await seedRow({
      ctx: CTX_OWNER,
      repoId: REPO_A,
      prNumber: 10,
    });
    await openSession(
      CTX_OWNER,
      await seedBrief(CTX_OWNER, pasted, "h10"),
      VIEWER,
      true,
    );
    await createTenantRepository(
      shared.handle,
      CTX_ACME,
    ).pullRequests.recordStack(fresh, {
      stack: { members: [], index: 1 },
      readAt: new Date(),
    });

    const page = await createInboxStore(shared.handle).list(makeListInput());

    const byNumber = new Map(
      page.items.map((item) => [item.pullRequest.prNumber, item]),
    );
    const stateOf = (n: number): InboxReviewState | null | undefined =>
      byNumber.get(n)?.reviewState;
    expect(stateOf(1)).toBe(InboxReviewStates.NEW);
    expect(stateOf(2)).toBe(InboxReviewStates.IN_PROGRESS);
    expect(stateOf(3)).toBe(InboxReviewStates.REVIEWED);
    expect(stateOf(4)).toBe(InboxReviewStates.UPDATED);
    expect(stateOf(5)).toBeNull();
    expect(byNumber.get(5)?.viewerIsAuthor).toBe(true);
    expect(stateOf(6)).toBe(InboxReviewStates.NEW);
    expect(stateOf(7)).toBe(InboxReviewStates.NEW);
    expect(byNumber.get(7)?.latestBrief).toBeUndefined();
    expect(stateOf(8)).toBe(InboxReviewStates.REVIEWED);
    expect(stateOf(9)).toBe(InboxReviewStates.UPDATED);
    expect(stateOf(10)).toBe(InboxReviewStates.REVIEWED);
    const latest = byNumber.get(1)?.latestBrief;
    expect(typeof latest?.id).toBe("bigint");
    expect(latest?.createdAt).toBeInstanceOf(Date);
    expect(byNumber.get(1)?.pullRequest.stack).toEqual({
      members: [],
      index: 1,
    });
    expect(byNumber.get(2)?.pullRequest.stack).toBeNull();
    expect(page.counts).toEqual({
      new: 3,
      inProgress: 1,
      reviewed: 3,
      updated: 2,
    });
    expect(page.total).toBe(10);
  });

  it("marks a row behind when GitHub reports a head past the brief", async () => {
    const behind = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
      githubHeadSha: "newer",
    });
    await seedBrief(CTX_ACME, behind, "h1");
    const current = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
      githubHeadSha: "h2",
    });
    await seedBrief(CTX_ACME, current, "h2");

    const page = await createInboxStore(shared.handle).list(makeListInput());

    const flags = page.items.map((item) => [
      item.pullRequest.prNumber,
      item.behind,
    ]);
    expect(flags).toEqual(
      expect.arrayContaining([
        [1, true],
        [2, false],
      ]),
    );
  });
});

describe("createInboxStore.list, the checkpoint", () => {
  async function readState(): Promise<InboxReviewState | null | undefined> {
    const page = await createInboxStore(shared.handle).list(makeListInput());
    return page.items[0]?.reviewState;
  }

  it("reads reviewed from a checkpoint at the latest brief head", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, prId, "h1");
    await seedCheckpoint(CTX_ACME, prId, VIEWER, "h1");

    expect(await readState()).toBe(InboxReviewStates.REVIEWED);
  });

  it("reads updated from a checkpoint at an older head", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, prId, "h1");
    await seedBrief(CTX_ACME, prId, "h2");
    await seedCheckpoint(CTX_ACME, prId, VIEWER, "h1");

    expect(await readState()).toBe(InboxReviewStates.UPDATED);
  });

  it("counts a review submitted on GitHub as reviewed", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
      githubHeadSha: "h1",
    });
    await seedCheckpoint(CTX_ACME, prId, VIEWER, "h1");

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(page.items[0]?.reviewState).toBe(InboxReviewStates.REVIEWED);
    expect(page.counts.reviewed).toBe(1);
  });

  it("a checkpoint past the latest brief head reads reviewed", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
      githubHeadSha: "h2",
    });
    await seedBrief(CTX_ACME, prId, "h1");
    await seedCheckpoint(CTX_ACME, prId, VIEWER, "h2");

    expect(await readState()).toBe(InboxReviewStates.REVIEWED);
  });

  async function seedSubmitAndCheckpoint(
    submittedAt: Date,
    checkpointAt: Date,
  ): Promise<void> {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, prId, "h1");
    const latest = await seedBrief(CTX_ACME, prId, "h2");
    await openSession(CTX_ACME, latest, VIEWER, true);
    await stampSubmittedReviews(submittedAt);
    await seedCheckpoint(CTX_ACME, prId, VIEWER, "h1", checkpointAt);
  }

  it("a submit newer than an older checkpoint reads reviewed", async () => {
    await seedSubmitAndCheckpoint(LATER, EARLIER);

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(page.items[0]?.reviewState).toBe(InboxReviewStates.REVIEWED);
    expect(page.counts.reviewed).toBe(1);
    expect(page.counts.updated).toBe(0);
  });

  it("a checkpoint newer than the submit reads from the checkpoint", async () => {
    await seedSubmitAndCheckpoint(EARLIER, LATER);

    expect(await readState()).toBe(InboxReviewStates.UPDATED);
  });

  it("a checkpoint at the submit's time wins the tie", async () => {
    await seedSubmitAndCheckpoint(EARLIER, EARLIER);

    expect(await readState()).toBe(InboxReviewStates.UPDATED);
  });
});

describe("createInboxStore.list, the latest brief", () => {
  it("is the newest head even when an older head was written last", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, prId, "head-1", new Date("2026-09-02T00:00:00Z"));
    await seedBrief(CTX_ACME, prId, "head-2", new Date("2026-09-01T00:00:00Z"));

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(page.items[0]?.latestBrief?.headSha).toBe("head-2");
  });

  it("archives at the newest head even when an older one was written last", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, prId, "head-1", new Date("2026-09-02T00:00:00Z"));
    await seedBrief(CTX_ACME, prId, "head-2", new Date("2026-09-01T00:00:00Z"));

    await createTenantRepository(shared.handle, CTX_ACME).archives.set(
      prId,
      VIEWER,
    );

    expect(await listNumbers()).toEqual([]);
    expect(await listNumbers({ filters: ARCHIVED_ONLY })).toEqual([1]);
  });
});

describe("createInboxStore.list, fold and sort", () => {
  async function seedFoldFixture(): Promise<void> {
    const at = (day: number): Date =>
      new Date(`2026-09-${String(day).padStart(2, "0")}T00:00:00Z`);
    // Reviewed and newest by update: sinks below the fold.
    const reviewed = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
      updatedAt: at(9),
    });
    await openSession(
      CTX_ACME,
      await seedBrief(CTX_ACME, reviewed, "h1", at(1)),
      VIEWER,
      true,
    );
    // New, updated on day 5, brief generated day 8.
    const newLater = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
      updatedAt: at(5),
    });
    await seedBrief(CTX_ACME, newLater, "h2", at(8));
    // New, updated on day 7, brief generated day 3.
    const newEarlier = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 3,
      updatedAt: at(7),
    });
    await seedBrief(CTX_OCTO, newEarlier, "h3", at(3));
    // In progress, updated day 8: still the reviewer's work, above the fold.
    const begun = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 4,
      updatedAt: at(8),
    });
    await openSession(
      CTX_OCTO,
      await seedBrief(CTX_OCTO, begun, "h4", at(6)),
      VIEWER,
    );
  }

  it("puts rows that need the viewer first, then the rest, by update", async () => {
    await seedFoldFixture();

    expect(await listNumbers({ sort: InboxSorts.UPDATED })).toEqual([
      4, 3, 2, 1,
    ]);
  });

  it("the mixed layout is one list in the sort's order", async () => {
    await seedFoldFixture();

    expect(
      await listNumbers({
        sort: InboxSorts.UPDATED,
        layout: InboxLayouts.MIXED,
      }),
    ).toEqual([1, 4, 3, 2]);
  });

  it("keeps the fold under the generated sort", async () => {
    await seedFoldFixture();

    expect(await listNumbers({ sort: InboxSorts.GENERATED })).toEqual([
      2, 4, 3, 1,
    ]);
  });

  it("a draft or a merged row sits below the fold whatever its state", async () => {
    await seedFoldFixture();
    await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 5,
      draft: true,
      updatedAt: new Date("2026-09-20T00:00:00Z"),
    });
    await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 6,
      lifecycle: {
        state: PrStates.MERGED,
        closedAt: new Date("2026-09-20T00:00:00Z"),
      },
      updatedAt: new Date("2026-09-20T00:00:00Z"),
    });
    const everyStatus = Object.values(InboxStatuses);

    const page = await createInboxStore(shared.handle).list(
      makeListInput({ filters: { ...DEFAULT_FILTERS, statuses: everyStatus } }),
    );

    expect(page.items.map((item) => item.pullRequest.prNumber)).toEqual([
      4, 3, 2, 6, 5, 1,
    ]);
    expect(page.counts.new).toBe(2);
  });
});

describe("createInboxStore.list, the created sort and the direction", () => {
  const makeSeptemberDay = (dayOfMonth: number): Date =>
    new Date(`2026-09-${String(dayOfMonth).padStart(2, "0")}T00:00:00Z`);
  const MIXED_BY_CREATED: Partial<InboxListInput> = {
    sort: InboxSorts.CREATED,
    layout: InboxLayouts.MIXED,
  };

  /** Created 1 newest, then 3, then 2; 4 has no creation time. Updated 2 newest, then 4, 3, 1. */
  async function seedCreatedFixture(): Promise<void> {
    const rows = [
      {
        prNumber: 1,
        createdAt: makeSeptemberDay(3),
        updatedAt: makeSeptemberDay(1),
      },
      {
        prNumber: 2,
        createdAt: makeSeptemberDay(1),
        updatedAt: makeSeptemberDay(9),
      },
      {
        prNumber: 3,
        createdAt: makeSeptemberDay(2),
        updatedAt: makeSeptemberDay(5),
      },
      { prNumber: 4, updatedAt: makeSeptemberDay(7) },
    ];
    for (const row of rows) {
      await seedRow({ ctx: CTX_ACME, repoId: REPO_A, ...row });
    }
  }

  it("lists the newest created pull request first", async () => {
    await seedCreatedFixture();

    expect(await listNumbers(MIXED_BY_CREATED)).toEqual([1, 3, 2, 4]);
  });

  it("ascending lists the oldest created first, the unknown still last", async () => {
    await seedCreatedFixture();

    expect(
      await listNumbers({
        ...MIXED_BY_CREATED,
        direction: InboxSortDirections.ASCENDING,
      }),
    ).toEqual([2, 3, 1, 4]);
  });

  it("the direction turns the update sort too", async () => {
    await seedCreatedFixture();

    expect(
      await listNumbers({
        sort: InboxSorts.UPDATED,
        layout: InboxLayouts.MIXED,
        direction: InboxSortDirections.ASCENDING,
      }),
    ).toEqual([1, 3, 4, 2]);
  });

  it("the fold stays first whichever way the sort runs", async () => {
    const reviewed = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
      createdAt: makeSeptemberDay(1),
    });
    const reviewedBrief = await seedBrief(CTX_ACME, reviewed, "h1");
    await openSession(CTX_ACME, reviewedBrief, VIEWER, true);
    for (const prNumber of [2, 3]) {
      const fresh = await seedRow({
        ctx: CTX_ACME,
        repoId: REPO_A,
        prNumber,
        createdAt: makeSeptemberDay(prNumber),
      });
      await seedBrief(CTX_ACME, fresh, `h${prNumber}`);
    }

    const ascending = await listNumbers({
      sort: InboxSorts.CREATED,
      direction: InboxSortDirections.ASCENDING,
    });
    const descending = await listNumbers({ sort: InboxSorts.CREATED });

    expect(ascending).toEqual([2, 3, 1]);
    expect(descending).toEqual([3, 2, 1]);
  });

  it("rows created at one instant page in a stable order", async () => {
    for (const prNumber of [1, 2, 3]) {
      await seedRow({
        ctx: CTX_ACME,
        repoId: REPO_A,
        prNumber,
        createdAt: makeSeptemberDay(1),
      });
    }
    const ascending: Partial<InboxListInput> = {
      ...MIXED_BY_CREATED,
      direction: InboxSortDirections.ASCENDING,
      pageSize: 2,
    };

    const first = await listNumbers({ ...ascending, page: 1 });
    const second = await listNumbers({ ...ascending, page: 2 });

    expect([...first, ...second]).toEqual([1, 2, 3]);
  });
});

describe("createInboxStore.list, visibility", () => {
  it("hides an installation row in a repository the viewer cannot read", async () => {
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 1 });
    await seedRow({ ctx: CTX_ACME, repoId: REPO_B, prNumber: 2 });
    await seedRow({ ctx: CTX_OWNER, repoId: REPO_B, prNumber: 2 });

    const page = await createInboxStore(shared.handle).list(
      makeListInput({ allowedRepoIds: [REPO_A] }),
    );

    expect(
      page.items.map((item) => [
        item.pullRequest.prNumber,
        item.pullRequest.source,
      ]),
    ).toEqual([
      [2, "url"],
      [1, "installation"],
    ]);
    expect(page.counts.new).toBe(2);
  });

  it("an archived row leaves the page, counts, total and repositories", async () => {
    const archived = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedRow({ ctx: CTX_OCTO, repoId: REPO_B, prNumber: 2 });
    await createTenantRepository(shared.handle, CTX_ACME).archives.set(
      archived,
      VIEWER,
    );

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(page.items.map((item) => item.pullRequest.prNumber)).toEqual([2]);
    expect(page.total).toBe(1);
    expect(page.counts.new).toBe(1);
    expect(page.repositories.map((repo) => repo.repoId)).toEqual([REPO_B]);
    expect(page.archivedTotal).toBe(1);
  });

  it("a newer brief lifts the archive", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, prId, "head-1", new Date("2026-09-01T00:00:00Z"));
    await createTenantRepository(shared.handle, CTX_ACME).archives.set(
      prId,
      VIEWER,
    );
    expect(await listNumbers()).toEqual([]);

    await seedBrief(CTX_ACME, prId, "head-2");

    expect(await listNumbers()).toEqual([1]);
    expect(await listNumbers({ filters: ARCHIVED_ONLY })).toEqual([]);
  });

  it("a brief at the same head, a retarget, keeps the archive", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedBrief(CTX_ACME, prId, "head-1", new Date("2026-09-01T00:00:00Z"));
    await createTenantRepository(shared.handle, CTX_ACME).archives.set(
      prId,
      VIEWER,
    );

    await seedBrief(CTX_ACME, prId, "head-1", undefined, "base-2");

    expect(await listNumbers()).toEqual([]);
    expect(await listNumbers({ filters: ARCHIVED_ONLY })).toEqual([1]);
  });

  it("the archived view lists its rows, which no view counts", async () => {
    const archived = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 2 });
    await createTenantRepository(shared.handle, CTX_ACME).archives.set(
      archived,
      VIEWER,
    );
    const store = createInboxStore(shared.handle);

    const inbox = await store.list(makeListInput());
    const view = await store.list(makeListInput({ filters: ARCHIVED_ONLY }));

    expect(inbox.counts).toEqual(view.counts);
    expect(view.counts.new).toBe(1);
    expect(view.items.map((item) => item.pullRequest.prNumber)).toEqual([1]);
    expect(view.total).toBe(1);
    expect(view.archivedTotal).toBe(1);
    expect(view.repositories.map((repo) => repo.repoId)).toEqual([REPO_A]);
  });

  it("the archived total ignores the other filters", async () => {
    const open = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    const merged = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
      lifecycle: {
        state: PrStates.MERGED,
        closedAt: new Date(),
      },
    });
    const archives = createTenantRepository(shared.handle, CTX_ACME).archives;
    await archives.set(open, VIEWER);
    await archives.set(merged, VIEWER);

    const page = await createInboxStore(shared.handle).list(makeListInput());
    const view = await createInboxStore(shared.handle).list(
      makeListInput({ filters: ARCHIVED_ONLY }),
    );

    expect(page.total).toBe(0);
    expect(page.repositories).toEqual([]);
    expect(page.archivedTotal).toBe(2);
    expect(view.total).toBe(1);
    expect(view.archivedTotal).toBe(2);
  });

  it("another reviewer's archive does not touch the viewer's list", async () => {
    const prId = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await createTenantRepository(shared.handle, CTX_ACME).archives.set(
      prId,
      OTHER,
    );

    expect(await listNumbers()).toEqual([1]);
    expect(await listNumbers({ filters: ARCHIVED_ONLY })).toEqual([]);
  });

  it("hides a url row shadowed by a visible installation row", async () => {
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 1 });
    await seedRow({ ctx: CTX_OWNER, repoId: REPO_A, prNumber: 1 });
    await seedRow({ ctx: CTX_OWNER, repoId: REPO_B, prNumber: 2 });

    const both = await createInboxStore(shared.handle).list(makeListInput());
    expect(
      both.items.map((item) => [
        item.pullRequest.prNumber,
        item.pullRequest.source,
      ]),
    ).toEqual([
      [2, "url"],
      [1, "installation"],
    ]);

    const noAcme = await createInboxStore(shared.handle).list(
      makeListInput({ installationIds: [OCTO] }),
    );
    expect(
      noAcme.items.map((item) => [
        item.pullRequest.prNumber,
        item.pullRequest.source,
      ]),
    ).toEqual([
      [2, "url"],
      [1, "url"],
    ]);
  });

  it("shows another owner's url rows to nobody else", async () => {
    await seedRow({
      ctx: { ownerUserId: OTHER },
      repoId: REPO_A,
      prNumber: 1,
    });

    expect(await listNumbers({ installationIds: [] })).toEqual([]);
  });
});

describe("createInboxStore.list, filters", () => {
  async function seedFilterFixture(): Promise<void> {
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 1 });
    await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
      draft: true,
    });
    await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 3,
      lifecycle: {
        state: PrStates.MERGED,
        closedAt: new Date(),
      },
    });
    await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 4,
      lifecycle: {
        state: PrStates.CLOSED,
        closedAt: new Date(),
      },
    });
    const mine = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 5,
      author: VIEWER_LOGIN,
    });
    await seedBrief(CTX_OCTO, mine, "h5");
    const reviewed = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 6,
    });
    await seedBrief(CTX_OCTO, reviewed, "h6");
    await seedCheckpoint(CTX_OCTO, reviewed, VIEWER, "h6");
  }

  it("a row with no author is nobody's own and shows under others", async () => {
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 1 });
    await internal(shared.handle).execute(
      sql`update pull_request set author_login = null`,
    );

    const page = await createInboxStore(shared.handle).list(
      makeListInput({
        filters: { ...DEFAULT_FILTERS, author: InboxAuthorFilters.OTHERS },
      }),
    );

    expect(page.items.map((item) => item.viewerIsAuthor)).toEqual([false]);
  });

  it("status defaults to open and draft; merged and closed opt in", async () => {
    await seedFilterFixture();

    // The open new row leads; the reviewed one, the viewer's own and the draft sink.
    expect(await listNumbers()).toEqual([1, 6, 5, 2]);
    expect(
      await listNumbers({
        filters: {
          ...DEFAULT_FILTERS,
          statuses: [InboxStatuses.MERGED, InboxStatuses.CLOSED],
        },
      }),
    ).toEqual([4, 3]);
    expect(
      await listNumbers({
        filters: { ...DEFAULT_FILTERS, statuses: [] },
      }),
    ).toHaveLength(6);
  });

  it("narrows by repository, review state, author and installation", async () => {
    await seedFilterFixture();
    const filtered = (filters: Partial<InboxFilters>) =>
      listNumbers({ filters: { ...DEFAULT_FILTERS, ...filters } });

    expect(await filtered({ repoIds: [REPO_A] })).toEqual([1, 2]);
    expect(
      await filtered({ reviewStates: [InboxReviewStates.REVIEWED] }),
    ).toEqual([6]);
    expect(await filtered({ author: InboxAuthorFilters.MINE })).toEqual([5]);
    expect(await filtered({ author: InboxAuthorFilters.OTHERS })).toEqual([
      1, 6, 2,
    ]);
    expect(await filtered({ installationIds: [OCTO] })).toEqual([6, 5]);
  });

  it("counts open rows and names every repository, whatever the filters", async () => {
    await seedFilterFixture();

    const page = await createInboxStore(shared.handle).list(
      makeListInput({ filters: { ...DEFAULT_FILTERS, repoIds: [REPO_A] } }),
    );

    expect(page.total).toBe(2);
    expect(page.counts).toEqual({
      new: 1,
      inProgress: 0,
      reviewed: 1,
      updated: 0,
    });
    expect(page.repositories).toEqual([
      { repoId: REPO_A, repoSlug: `org/repo-${REPO_A}` },
      { repoId: REPO_B, repoSlug: `org/repo-${REPO_B}` },
    ]);
  });

  it("a repository named by one row and not another keeps its name", async () => {
    await seedFilterFixture();
    await createTenantRepository(shared.handle, CTX_ACME).pullRequests.upsert({
      repoId: REPO_A,
      prNumber: 99,
      title: "PR 99",
      state: PrStates.OPEN,
    });

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(
      page.repositories.find((repository) => repository.repoId === REPO_A),
    ).toEqual({ repoId: REPO_A, repoSlug: `org/repo-${REPO_A}` });
  });
});

describe("createInboxStore.list, held heads", () => {
  it("the held view lists only rows whose newest head is held", async () => {
    const held = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedGeneration(CTX_ACME, held, "h1", GenerationStatuses.HELD);
    const done = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
    });
    await seedGeneration(CTX_ACME, done, "h2", GenerationStatuses.SUCCEEDED);
    const moved = await seedRow({
      ctx: CTX_OCTO,
      repoId: REPO_B,
      prNumber: 3,
    });
    await seedGeneration(CTX_OCTO, moved, "h3a", GenerationStatuses.HELD);
    await seedGeneration(
      CTX_OCTO,
      moved,
      "h3b",
      GenerationStatuses.PENDING,
      LATER,
    );
    const pasted = await seedRow({
      ctx: CTX_OWNER,
      repoId: REPO_B,
      prNumber: 4,
    });
    await seedGeneration(CTX_OWNER, pasted, "h4", GenerationStatuses.HELD);
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 5 });
    const store = createInboxStore(shared.handle);

    const inbox = await store.list(makeListInput());
    const view = await store.list(makeListInput({ filters: HELD_ONLY }));

    expect(inbox.total).toBe(5);
    expect(inbox.heldTotal).toBe(2);
    expect(view.items.map((item) => item.pullRequest.prNumber)).toEqual([4, 1]);
    expect(view.total).toBe(2);
    expect(view.heldTotal).toBe(2);
    expect(view.counts).toEqual(inbox.counts);
  });

  it("the held total follows the filters and skips a merged pull request", async () => {
    const open = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    const merged = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
      lifecycle: { state: PrStates.MERGED, closedAt: new Date() },
    });
    const archived = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 3,
    });
    for (const [prId, head] of [
      [open, "h1"],
      [merged, "h2"],
      [archived, "h3"],
    ] as const) {
      await seedGeneration(CTX_ACME, prId, head, GenerationStatuses.HELD);
    }
    await createTenantRepository(shared.handle, CTX_ACME).archives.set(
      archived,
      VIEWER,
    );
    const store = createInboxStore(shared.handle);
    const everyStatus: InboxFilters = {
      ...HELD_ONLY,
      statuses: Object.values(InboxStatuses),
    };

    const inbox = await store.list(makeListInput({ filters: HELD_ONLY }));
    const widened = await store.list(makeListInput({ filters: everyStatus }));
    const archive = await store.list(
      makeListInput({
        filters: { ...HELD_ONLY, archived: ARCHIVED_ONLY.archived },
      }),
    );

    expect(inbox.items.map((item) => item.pullRequest.prNumber)).toEqual([1]);
    expect(inbox.heldTotal).toBe(1);
    expect(widened.items.map((item) => item.pullRequest.prNumber)).toEqual([1]);
    expect(widened.heldTotal).toBe(1);
    expect(archive.items.map((item) => item.pullRequest.prNumber)).toEqual([3]);
    expect(archive.heldTotal).toBe(1);
  });

  it("never lists or counts a held row outside the viewer's reach", async () => {
    const unreadable = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_B,
      prNumber: 1,
    });
    await seedGeneration(CTX_ACME, unreadable, "h1", GenerationStatuses.HELD);
    const othersPaste = await seedRow({
      ctx: { ownerUserId: OTHER },
      repoId: REPO_A,
      prNumber: 2,
    });
    await seedGeneration(
      { ownerUserId: OTHER },
      othersPaste,
      "h2",
      GenerationStatuses.HELD,
    );
    const store = createInboxStore(shared.handle);
    const reach = { allowedRepoIds: [REPO_A] };

    const inbox = await store.list(makeListInput(reach));
    const view = await store.list(
      makeListInput({ ...reach, filters: HELD_ONLY }),
    );

    expect(inbox.heldTotal).toBe(0);
    expect(view.items).toEqual([]);
    expect(view.total).toBe(0);
  });
});

describe("createInboxStore.list, the newest run", () => {
  it("a url row and an installation row for one pull request keep their own", async () => {
    const installed = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    const pasted = await seedRow({
      ctx: CTX_OWNER,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedGeneration(CTX_ACME, installed, "h1", GenerationStatuses.HELD);
    await seedGeneration(
      CTX_OWNER,
      pasted,
      "h1",
      GenerationStatuses.PENDING,
      LATER,
    );
    const store = createInboxStore(shared.handle);

    const reached = await store.list(makeListInput());
    const unreached = await store.list(
      makeListInput({ installationIds: [OCTO] }),
    );

    expect(
      reached.items.map((item) => [
        item.pullRequest.id,
        item.latestGeneration?.status,
      ]),
    ).toEqual([[installed, GenerationStatuses.HELD]]);
    expect(
      unreached.items.map((item) => [
        item.pullRequest.id,
        item.latestGeneration?.status,
      ]),
    ).toEqual([[pasted, GenerationStatuses.PENDING]]);
  });

  it("never comes from another installation or owner", async () => {
    const installed = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    const pasted = await seedRow({
      ctx: CTX_OWNER,
      repoId: REPO_B,
      prNumber: 2,
    });
    const succeeded = GenerationStatuses.SUCCEEDED;
    const pending = GenerationStatuses.PENDING;
    await seedGeneration(CTX_ACME, installed, "own", succeeded);
    await seedGeneration(CTX_OCTO, installed, "x1", pending, LATER);
    await seedGeneration(CTX_OWNER, installed, "x2", pending, LATER);
    await seedGeneration(CTX_ACME, pasted, "x3", pending, LATER);

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(
      page.items.map((item) => [
        item.pullRequest.id,
        item.latestGeneration?.status,
      ]),
    ).toEqual([
      [pasted, undefined],
      [installed, succeeded],
    ]);
  });

  it("is a brief run, never a later comparison run", async () => {
    const briefed = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    await seedGeneration(CTX_ACME, briefed, "h1", GenerationStatuses.SUCCEEDED);
    await internal(shared.handle).insert(generation).values({
      installationId: ACME,
      pullRequestId: briefed,
      kind: GenerationKinds.DELTA,
      headSha: "h1",
      baselineSha: "h0",
      status: GenerationStatuses.PENDING,
      triggeredAt: LATER,
    });

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(page.items.map((item) => item.latestGeneration?.status)).toEqual([
      GenerationStatuses.SUCCEEDED,
    ]);
  });

  it("is the last triggered one, the later row winning a tie", async () => {
    const moved = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 1,
    });
    const tied = await seedRow({
      ctx: CTX_ACME,
      repoId: REPO_A,
      prNumber: 2,
    });
    const { HELD, PENDING, SUCCEEDED } = GenerationStatuses;
    await seedGeneration(CTX_ACME, moved, "new", PENDING, LATER);
    await seedGeneration(CTX_ACME, moved, "old", SUCCEEDED, EARLIER);
    await seedGeneration(CTX_ACME, tied, "first", SUCCEEDED);
    await seedGeneration(CTX_ACME, tied, "second", HELD);

    const page = await createInboxStore(shared.handle).list(makeListInput());

    expect(page.items.map((item) => item.latestGeneration)).toEqual([
      {
        status: HELD,
        phase: null,
        attempts: 0,
        errorCode: null,
        errorParams: null,
        unmetConditions: HELD_CONDITIONS,
        updatedAt: expect.any(Date),
      },
      expect.objectContaining({ status: PENDING }),
    ]);
  });
});

describe("createInboxStore.list, pages", () => {
  it("refuses a page or page size that is not a whole number of at least 1", async () => {
    const store = createInboxStore(shared.handle);

    await expect(store.list(makeListInput({ page: 0 }))).rejects.toThrow(
      "whole pages",
    );
    await expect(store.list(makeListInput({ page: 1.5 }))).rejects.toThrow(
      "whole pages",
    );
    await expect(store.list(makeListInput({ pageSize: 0 }))).rejects.toThrow(
      "whole pages",
    );
  });

  it("narrowing to an installation keeps the viewer's own url rows", async () => {
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 1 });
    await seedRow({ ctx: CTX_OCTO, repoId: REPO_B, prNumber: 2 });
    await seedRow({ ctx: CTX_OWNER, repoId: REPO_B, prNumber: 3 });

    expect(
      await listNumbers({
        filters: { ...DEFAULT_FILTERS, installationIds: [ACME] },
      }),
    ).toEqual([3, 1]);
  });

  it("a page past the end is empty and carries the true total", async () => {
    for (const prNumber of [1, 2, 3]) {
      await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber });
    }

    const second = await createInboxStore(shared.handle).list(
      makeListInput({ page: 2, pageSize: 2 }),
    );
    const past = await createInboxStore(shared.handle).list(
      makeListInput({ page: 5, pageSize: 2 }),
    );

    expect(second.items.map((item) => item.pullRequest.prNumber)).toEqual([1]);
    expect(second.total).toBe(3);
    expect(past.items).toEqual([]);
    expect(past.total).toBe(3);
    expect(past.page).toBe(5);
  });
});

const SORTS: readonly InboxSort[] = Object.values(InboxSorts);
describe("createInboxStore.list, an empty reach", () => {
  it.each(SORTS)("lists only the viewer's url rows under %s", async (sort) => {
    await seedRow({ ctx: CTX_ACME, repoId: REPO_A, prNumber: 1 });
    await seedRow({ ctx: CTX_OWNER, repoId: REPO_B, prNumber: 2 });

    expect(await listNumbers({ installationIds: [], sort })).toEqual([2]);
  });
});
