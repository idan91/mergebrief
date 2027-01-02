// Tenant-repository tests. Prove the tenancy invariant end to end on real
// Postgres semantics (PGlite): tenant A cannot read or attach to tenant B's
// rows, cross-tenant child writes are rejected WITHOUT a DB write, and the
// upsert paths are idempotent. Plus a type-level guard that the package's
// public surface never leaks a queryable database handle.
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  createDb,
  createIngestRoutines,
  createTenantRepository,
  EntryCommentSwapErrorCodes,
  parseTenantContext,
  safeParseTenantContext,
  ScopeViolationError,
  type AppDatabase,
  type PullRequestLifecycle,
  type PullRequestRow,
  type PullRequestUpsertInput,
  type TenantContext,
  type TenantRepository,
} from "../src/index";
import { approveTestTrigger } from "../src/testing";
import {
  isInstallationId,
  isRepoId,
  isReviewerId,
  type InstallationId,
  type RepoId,
  type ReviewerId,
} from "../src/types";
import { PrStates } from "types/pull-requests";
import { brandWith, registerSharedPglite } from "./helpers";

const shared = registerSharedPglite();

const TENANT_A: InstallationId = brandWith(isInstallationId, 1000n);
const TENANT_B: InstallationId = brandWith(isInstallationId, 2000n);
const REPO: RepoId = brandWith(isRepoId, 777n);
const REVIEWER: ReviewerId = brandWith(isReviewerId, 31337n);

const CTX_A: TenantContext = { installationId: TENANT_A };
const CTX_B: TenantContext = { installationId: TENANT_B };

function upsertInput(
  prNumber: number,
  lifecycle: PullRequestLifecycle = { state: PrStates.OPEN },
): PullRequestUpsertInput {
  return { repoId: REPO, prNumber, repoSlug: "acme/widgets", ...lifecycle };
}

describe("createTenantRepository row_version", () => {
  it("moves row_version on every pull_request write", async () => {
    const handle = shared.handle;
    const { pullRequests } = createTenantRepository(handle, CTX_A);
    const readAt = new Date("2026-09-20T12:00:00Z");
    const stack = { stack: { members: [], index: 1 }, readAt };

    const inserted = await pullRequests.upsert(upsertInput(7));
    const upserted = await pullRequests.upsert(upsertInput(7));
    const advanced = await pullRequests.advanceGithubUpdatedAt(
      inserted.id,
      readAt,
    );
    const swapped = await pullRequests.swapEntryComment(inserted.id, {
      seen: null,
      next: 9001n,
    });
    const commented = swapped.ok ? swapped.value : undefined;
    const drafted = await pullRequests.setDraft(inserted.id, true, readAt);
    const stacked = await pullRequests.recordStack(inserted.id, stack);
    const approved = await approveTestTrigger(
      handle,
      CTX_A,
      inserted.id,
      REVIEWER,
    );
    await createIngestRoutines(handle, CTX_A).turnOnGenerateEveryPush({
      pullRequestId: inserted.id,
      userId: REVIEWER,
    });
    const everyPush = await pullRequests.getById(inserted.id);
    const everyPushOff = await pullRequests.turnOffGenerateEveryPush(
      inserted.id,
    );
    await pullRequests.stampReviewRequestedMet(inserted.id);
    const reviewStamped = await pullRequests.getById(inserted.id);
    await pullRequests.stampPathsMet(inserted.id, "digest");
    const pathsStamped = await pullRequests.getById(inserted.id);
    const versions = [
      inserted,
      upserted,
      advanced,
      commented,
      drafted,
      stacked,
      approved,
      everyPush,
      everyPushOff,
      reviewStamped,
      pathsStamped,
    ];

    expect(versions.map((row) => row?.rowVersion)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });
});

describe("createTenantRepository tenant isolation on reads", () => {
  it("A cannot read a pull_request B wrote under the same repo and number", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);

    await b.pullRequests.upsert(upsertInput(7));

    // Same natural key apart from installation_id → invisible to A.
    expect(await a.pullRequests.getByNumber(REPO, 7)).toBeUndefined();
    // B still sees its own row.
    const bRow = await b.pullRequests.getByNumber(REPO, 7);
    expect(bRow?.installationId).toBe(TENANT_B);
  });

  it("A and B keep independent rows under the same natural key", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);

    await a.pullRequests.upsert(upsertInput(7, { state: PrStates.OPEN }));
    await b.pullRequests.upsert(
      upsertInput(7, {
        state: PrStates.MERGED,
        closedAt: new Date(),
      }),
    );

    expect((await a.pullRequests.getByNumber(REPO, 7))?.state).toBe(
      PrStates.OPEN,
    );
    expect((await b.pullRequests.getByNumber(REPO, 7))?.state).toBe(
      PrStates.MERGED,
    );
  });

  it("A cannot read a checkpoint written under B", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);

    const bPr = await b.pullRequests.upsert(upsertInput(7));
    await b.checkpoints.upsertOnSubmit({
      pullRequestId: bPr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "a".repeat(40),
      submittedAt: new Date(),
    });

    expect(await a.checkpoints.get(bPr.id, REVIEWER)).toBeUndefined();
    expect(await b.checkpoints.get(bPr.id, REVIEWER)).toBeDefined();
  });
});

describe("createTenantRepository refuses cross-tenant child writes", () => {
  it("rejects a checkpoint whose pull_request belongs to another tenant", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);

    // Parent PR lives under B.
    const bPr = await b.pullRequests.upsert(upsertInput(7));

    // A tries to attach a checkpoint to B's PR by surrogate id.
    const crossTenantWrite = a.checkpoints.upsertOnSubmit({
      pullRequestId: bPr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "a".repeat(40),
      submittedAt: new Date(),
    });
    await expect(crossTenantWrite).rejects.toBeInstanceOf(ScopeViolationError);

    // No row was written under EITHER tenant.
    expect(await a.checkpoints.get(bPr.id, REVIEWER)).toBeUndefined();
    expect(await b.checkpoints.get(bPr.id, REVIEWER)).toBeUndefined();
  });

  it("advanceGithubUpdatedAt keeps the newer value, refuses another tenant", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);
    const later = new Date("2026-09-20T12:00:00Z");
    const earlier = new Date("2026-09-19T12:00:00Z");

    const aPr = await a.pullRequests.upsert(upsertInput(7));
    const advanced = await a.pullRequests.advanceGithubUpdatedAt(aPr.id, later);
    const held = await a.pullRequests.advanceGithubUpdatedAt(aPr.id, earlier);
    const foreign = await b.pullRequests.advanceGithubUpdatedAt(aPr.id, later);

    expect(advanced?.githubUpdatedAt).toEqual(later);
    expect(held?.githubUpdatedAt).toEqual(later);
    expect(held?.updatedAt).toEqual(advanced?.updatedAt);
    expect(held?.rowVersion).toBe(advanced?.rowVersion);
    expect(advanced?.rowVersion).toBe(aPr.rowVersion + 1);
    expect(advanced !== undefined && advanced.updatedAt > aPr.updatedAt).toBe(
      true,
    );
    expect(foreign).toBeUndefined();
  });

  it("swapEntryComment on a PR outside the tenant answers not-found", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);

    const bPr = await b.pullRequests.upsert(upsertInput(7));
    const result = await a.pullRequests.swapEntryComment(bPr.id, {
      seen: null,
      next: 9001n,
    });

    expect(result).toEqual({
      ok: false,
      error: { code: EntryCommentSwapErrorCodes.NOT_FOUND },
    });
    // B's PR is untouched.
    expect(
      (await b.pullRequests.getByNumber(REPO, 7))?.entryCommentId,
    ).toBeNull();
  });
});

describe("createTenantRepository entry comment rotation", () => {
  it("swapEntryComment stores and rotates the comment id", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);

    const pr = await a.pullRequests.upsert(upsertInput(7));
    expect(pr.entryCommentId).toBeNull();

    const first = await a.pullRequests.swapEntryComment(pr.id, {
      seen: null,
      next: 9001n,
    });
    expect(first.ok && first.value.entryCommentId).toBe(9001n);

    // Rotation: a repost replaces the stored id in place.
    const second = await a.pullRequests.swapEntryComment(pr.id, {
      seen: 9001n,
      next: 9002n,
    });
    expect(second.ok && second.value.entryCommentId).toBe(9002n);
    expect((await a.pullRequests.getById(pr.id))?.entryCommentId).toBe(9002n);
  });

  it("swapEntryComment refuses a moved row with the id it holds", async () => {
    const handle = shared.handle;
    const tenantA = createTenantRepository(handle, CTX_A);
    const pr = await tenantA.pullRequests.upsert(upsertInput(7));
    await tenantA.pullRequests.swapEntryComment(pr.id, {
      seen: null,
      next: 9001n,
    });

    const fromEmpty = await tenantA.pullRequests.swapEntryComment(pr.id, {
      seen: null,
      next: 9002n,
    });
    const fromOther = await tenantA.pullRequests.swapEntryComment(pr.id, {
      seen: 9003n,
      next: null,
    });

    const lost = {
      ok: false,
      error: {
        code: EntryCommentSwapErrorCodes.SWAP_LOST,
        entryCommentId: 9001n,
      },
    };
    expect(fromEmpty).toEqual(lost);
    expect(fromOther).toEqual(lost);
    expect((await tenantA.pullRequests.getById(pr.id))?.entryCommentId).toBe(
      9001n,
    );
  });
});

describe("createTenantRepository upsert, GitHub's creation time", () => {
  const OPENED = new Date("2026-09-01T08:00:00Z");

  it("stores the creation time and fills it on a row that had none", async () => {
    const handle = shared.handle;
    const { pullRequests } = createTenantRepository(handle, CTX_A);
    const stored = await pullRequests.upsert(upsertInput(7));

    const filled = await pullRequests.upsert({
      ...upsertInput(7),
      githubCreatedAt: OPENED,
    });

    expect(stored.githubCreatedAt).toBeNull();
    expect(filled.githubCreatedAt).toEqual(OPENED);
  });

  it("an event that names no creation time keeps the stored one", async () => {
    const handle = shared.handle;
    const { pullRequests } = createTenantRepository(handle, CTX_A);
    await pullRequests.upsert({ ...upsertInput(7), githubCreatedAt: OPENED });

    const kept = await pullRequests.upsert(upsertInput(7));

    expect(kept.githubCreatedAt).toEqual(OPENED);
  });
});

describe("createTenantRepository setDraft, the mark-ready flip", () => {
  const FLIP_AT = new Date("2026-09-20T12:00:00Z");
  const WEBHOOK_AT = new Date("2026-09-20T12:05:00Z");

  it("setDraft leaves a row a newer webhook already wrote", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const pr = await a.pullRequests.upsert({
      ...upsertInput(7),
      draft: true,
      githubUpdatedAt: WEBHOOK_AT,
    });

    const result = await a.pullRequests.setDraft(pr.id, false, FLIP_AT);

    expect(result?.draft).toBe(true);
    expect(result?.rowVersion).toBe(pr.rowVersion);
    expect((await a.pullRequests.getById(pr.id))?.draft).toBe(true);
  });

  it("setDraft never writes the row's github_updated_at", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const pr = await a.pullRequests.upsert({
      ...upsertInput(7),
      draft: true,
      githubUpdatedAt: FLIP_AT,
    });

    const result = await a.pullRequests.setDraft(pr.id, false, WEBHOOK_AT);

    expect(result?.draft).toBe(false);
    expect(result?.githubUpdatedAt).toEqual(FLIP_AT);
  });

  it("flips draft=true to false in place and is idempotent", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);

    const pr = await a.pullRequests.upsert({ ...upsertInput(7), draft: true });
    expect(pr.draft).toBe(true);

    const flipped = await a.pullRequests.setDraft(pr.id, false, FLIP_AT);
    expect(flipped?.draft).toBe(false);
    expect((await a.pullRequests.getById(pr.id))?.draft).toBe(false);

    // Idempotent: a second flip (e.g. a double-POST) is a clean no-op write.
    const again = await a.pullRequests.setDraft(pr.id, false, FLIP_AT);
    expect(again?.draft).toBe(false);
  });

  it("setDraft outside the tenant returns undefined, touches nothing", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);

    const bPr = await b.pullRequests.upsert({ ...upsertInput(7), draft: true });
    const result = await a.pullRequests.setDraft(bPr.id, false, FLIP_AT);

    expect(result).toBeUndefined();
    // B's draft PR is untouched.
    expect((await b.pullRequests.getByNumber(REPO, 7))?.draft).toBe(true);
  });
});

describe("createTenantRepository recordStack, the last stack GitHub resolved", () => {
  const STACK_AT = new Date("2026-09-24T10:00:00Z");
  const LATER = new Date("2026-09-24T11:00:00Z");
  const FIRST_STACK = {
    members: [
      { number: 7, title: "one" },
      { number: 8, title: "two" },
    ],
    index: 1,
  };

  it("writes the stack and its read time, and a later write overwrites", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const pr = await a.pullRequests.upsert(upsertInput(7));
    expect(pr.stack).toBeNull();
    expect(pr.stackReadAt).toBeNull();

    const first = await a.pullRequests.recordStack(pr.id, {
      stack: FIRST_STACK,
      readAt: STACK_AT,
    });
    expect(first?.stack).toEqual(FIRST_STACK);
    expect(first?.stackReadAt).toEqual(STACK_AT);

    const fork = { children: [{ number: 8, title: "two" }] };
    const second = await a.pullRequests.recordStack(pr.id, {
      stack: fork,
      readAt: LATER,
    });
    expect(second).toBeDefined();
    const stored = await a.pullRequests.getById(pr.id);
    expect(stored?.stack).toEqual(fork);
    expect(stored?.stackReadAt).toEqual(LATER);
  });

  it("recordStack outside the tenant returns undefined, touches nothing", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const b = createTenantRepository(handle, CTX_B);
    const bPr = await b.pullRequests.upsert(upsertInput(7));

    const result = await a.pullRequests.recordStack(bPr.id, {
      stack: FIRST_STACK,
      readAt: STACK_AT,
    });

    expect(result).toBeUndefined();
    expect((await b.pullRequests.getById(bPr.id))?.stack).toBeNull();
  });
});

describe("createTenantRepository idempotent upserts", () => {
  it("pull_request upsert is idempotent and mutates state in place", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);

    const first = await a.pullRequests.upsert(
      upsertInput(7, { state: PrStates.OPEN }),
    );
    const second = await a.pullRequests.upsert(
      upsertInput(7, {
        state: PrStates.MERGED,
        closedAt: new Date(),
      }),
    );

    expect(second.id).toBe(first.id); // same row
    expect(second.state).toBe(PrStates.MERGED); // updated in place
  });

  it("reopening a closed PR clears its close time", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);

    const closed = await a.pullRequests.upsert(
      upsertInput(7, {
        state: PrStates.CLOSED,
        closedAt: new Date("2026-07-01T00:00:00Z"),
      }),
    );
    expect(closed.closedAt).not.toBeNull();

    // Reopening must clear the close time, or the sweep would still see it.
    const viaUpsert = await a.pullRequests.upsert(
      upsertInput(7, { state: PrStates.OPEN }),
    );
    expect(viaUpsert.closedAt).toBeNull();
  });

  it("checkpoint upsertOnSubmit is idempotent and advances the sha", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const pr = await a.pullRequests.upsert(upsertInput(7));

    const first = await a.checkpoints.upsertOnSubmit({
      pullRequestId: pr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "a".repeat(40),
      submittedAt: new Date(),
    });
    const second = await a.checkpoints.upsertOnSubmit({
      pullRequestId: pr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "b".repeat(40),
      submittedAt: new Date(),
    });

    expect(second.id).toBe(first.id); // one row per (reviewer, PR)
    expect(second.lastSubmittedSha).toBe("b".repeat(40));
  });

  it("checkpoint upsertOnSubmit never regresses to an older submitted_at", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const pr = await a.pullRequests.upsert(upsertInput(7));

    await a.checkpoints.upsertOnSubmit({
      pullRequestId: pr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "b".repeat(40),
      submittedAt: new Date("2026-07-07T12:00:00Z"),
    });

    // An out-of-order (stale) delivery: older submitted_at, different SHA.
    const stale = await a.checkpoints.upsertOnSubmit({
      pullRequestId: pr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "a".repeat(40),
      submittedAt: new Date("2026-07-07T11:00:00Z"),
    });
    // Newest-submission-wins: the returned row is the CURRENT (newer) state.
    expect(stale.lastSubmittedSha).toBe("b".repeat(40));
    expect(stale.submittedAt).toEqual(new Date("2026-07-07T12:00:00Z"));

    const current = await a.checkpoints.get(pr.id, REVIEWER);
    expect(current?.lastSubmittedSha).toBe("b".repeat(40));
  });

  it("checkpoint upsertOnSubmit re-applies an equal submitted_at", async () => {
    const handle = shared.handle;
    const a = createTenantRepository(handle, CTX_A);
    const pr = await a.pullRequests.upsert(upsertInput(7));
    const at = new Date("2026-07-07T12:00:00Z");

    const first = await a.checkpoints.upsertOnSubmit({
      pullRequestId: pr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "a".repeat(40),
      submittedAt: at,
    });
    const redelivery = await a.checkpoints.upsertOnSubmit({
      pullRequestId: pr.id,
      reviewerId: REVIEWER,
      lastSubmittedSha: "a".repeat(40),
      submittedAt: at,
    });
    expect(redelivery.id).toBe(first.id);
    expect(redelivery.lastSubmittedSha).toBe("a".repeat(40));
  });
});

describe("parseTenantContext boundary validation", () => {
  it("accepts installationId as bigint, number, or numeric string", () => {
    expect(parseTenantContext({ installationId: 42n }).installationId).toBe(
      42n,
    );
    expect(parseTenantContext({ installationId: 42 }).installationId).toBe(42n);
    expect(parseTenantContext({ installationId: "42" }).installationId).toBe(
      42n,
    );
  });

  it("accepts the worker payload's snake_case key", () => {
    expect(parseTenantContext({ installation_id: "99" }).installationId).toBe(
      99n,
    );
  });

  it("rejects non-positive or non-integral installation ids", () => {
    expect(safeParseTenantContext({ installationId: 0 }).ok).toBe(false);
    expect(safeParseTenantContext({ installationId: -5 }).ok).toBe(false);
    expect(safeParseTenantContext({ installationId: "abc" }).ok).toBe(false);
    expect(safeParseTenantContext({}).ok).toBe(false);
  });
});

describe("compile-time containment", () => {
  it("the opaque AppDatabase exposes no queryable surface", () => {
    // A live handle carries none of drizzle's query methods; the only thing
    // a consumer can do with it is pass it to createTenantRepository.
    expectTypeOf<AppDatabase>().not.toHaveProperty("insert");
    expectTypeOf<AppDatabase>().not.toHaveProperty("select");
    expectTypeOf<AppDatabase>().not.toHaveProperty("update");
    expectTypeOf<AppDatabase>().not.toHaveProperty("delete");
    expectTypeOf<AppDatabase>().not.toHaveProperty("transaction");
    // createDb hands back exactly the opaque handle, not a raw drizzle db.
    expectTypeOf(createDb).returns.toEqualTypeOf<AppDatabase>();
    // The repository's row type is the schema select shape, not a db handle.
    expectTypeOf<PullRequestRow>().toHaveProperty("installationId");
  });

  it("TenantRepository offers no path to an unscoped query", () => {
    // No raw-handle escape hatch on the consumer-facing interface; the
    // stage-4 ArtifactStore uses the in-package internal() unwrap instead.
    expectTypeOf<TenantRepository>().not.toHaveProperty("withTenant");
    // Credential rows live on the session boundary, never behind a scope.
    expectTypeOf<TenantRepository>().not.toHaveProperty("sessions");
    // And no drizzle query surface directly on the repository either.
    expectTypeOf<TenantRepository>().not.toHaveProperty("insert");
    expectTypeOf<TenantRepository>().not.toHaveProperty("select");
    expectTypeOf<TenantRepository>().not.toHaveProperty("update");
    expectTypeOf<TenantRepository>().not.toHaveProperty("delete");
    expectTypeOf<TenantRepository>().not.toHaveProperty("transaction");
  });
});
