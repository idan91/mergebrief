// The session row locks cannot be proven on PGlite, which runs one
// connection. This suite runs only against a real Postgres named by
// MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset, red under CI.
import { and, eq } from "drizzle-orm";
import { CommentAnchorKinds, PrStates, ReviewOutcomes } from "types";
import { describe, expect, it } from "vitest";
import { internal } from "../src/db/handle";
import {
  createArtifactStore,
  createReviewAttempts,
  createTenantRepository,
  ReviewSessionErrorCodes,
} from "../src/index";
import type {
  AppDatabase,
  ReviewSessionKey,
  TenantRepository,
} from "../src/index";
import { reviewDraftComment } from "../src/schema/review-draft-comment";
import { reviewSession } from "../src/schema/review-session";
import {
  isReviewerId,
  type BriefRowId,
  type PullRequestRowId,
  type ReviewerId,
} from "../src/types";
import {
  brandWith,
  connectMigrated,
  deleteTenantRows,
  makeFixture,
  waitMs,
  type TenantFixture,
} from "./helpers";
import { readTestPostgresUrl } from "../src/testing";
import { STORED_BODY_VERSION } from "brief-core/artifact";

const databaseUrl = readTestPostgresUrl(process.env);
const REVIEWER: ReviewerId = brandWith(isReviewerId, 31337n);
const HOLD_MS = 300;
const DRAFT_CAP = 64;

interface World {
  readonly handle: AppDatabase;
  readonly attempts: ReturnType<typeof createReviewAttempts>;
  readonly sessions: TenantRepository["reviewSessions"];
  readonly older: ReviewSessionKey;
  readonly newer: ReviewSessionKey;
}

interface Gate {
  readonly opened: Promise<void>;
  open(): void;
}

function makeGate(): Gate {
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open() };
}

async function seedBrief(
  handle: AppDatabase,
  fixture: TenantFixture,
  pullRequestId: PullRequestRowId,
  headIndex: number,
): Promise<BriefRowId> {
  const written = await createArtifactStore(handle, fixture.ctx).briefs.write({
    pullRequestId,
    baseSha: "base",
    headSha: `head-${headIndex}`,
    headIndex,
    commitCount: headIndex,
    provider: "anthropic",
    model: "test",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    body: '{"changeGroups":[],"chunks":[]}',
    carriedChunkIds: [],
    anchorState: "anchored",
    usedGroupIds: [],
  });
  return written.id;
}

/** One PR with two Briefs, the reviewer's session keys on each. */
async function seedWorld(
  handle: AppDatabase,
  fixture: TenantFixture,
): Promise<World> {
  const repo = createTenantRepository(handle, fixture.ctx);
  const pr = await repo.pullRequests.upsert({
    repoId: fixture.repoId,
    prNumber: 1,
    state: PrStates.OPEN,
    repoSlug: "acme/lock",
  });
  const older = await seedBrief(handle, fixture, pr.id, 1);
  const newer = await seedBrief(handle, fixture, pr.id, 2);
  return {
    handle,
    attempts: createReviewAttempts(handle, fixture.ctx),
    sessions: repo.reviewSessions,
    older: { briefId: older, reviewerId: REVIEWER },
    newer: { briefId: newer, reviewerId: REVIEWER },
  };
}

/** Run a test body against a seeded world, then drop the tenant's rows. */
async function runInWorld(body: (world: World) => Promise<void>) {
  if (databaseUrl === undefined) {
    throw new Error("unreachable");
  }
  const fixture = makeFixture();
  const handle = await connectMigrated(databaseUrl);
  try {
    await body(await seedWorld(handle, fixture));
  } finally {
    await deleteTenantRows(handle, fixture.tenant);
  }
}

const FILE_ANCHOR = { kind: CommentAnchorKinds.FILE, file: "src/app.ts" };

async function addDraft(world: World, key: ReviewSessionKey, body: string) {
  return world.sessions.addDraft(key, { anchor: FILE_ANCHOR, body });
}

/**
 * Stand in for a session write in flight: lock the session row the way every
 * write does, insert a draft under it, then hold the transaction open until
 * `release` opens.
 */
async function holdSessionWrite(
  world: World,
  key: ReviewSessionKey,
  body: string,
  gates: { readonly entered: Gate; readonly release: Gate },
): Promise<void> {
  await internal(world.handle).transaction(async (tx) => {
    const locked = await tx
      .select({
        id: reviewSession.id,
        installationId: reviewSession.installationId,
      })
      .from(reviewSession)
      .where(
        and(
          eq(reviewSession.briefId, key.briefId),
          eq(reviewSession.reviewerId, key.reviewerId),
        ),
      )
      .for("update");
    const session = locked[0];
    if (session === undefined) {
      throw new Error("no session to hold");
    }
    await tx.insert(reviewDraftComment).values({
      installationId: session.installationId,
      reviewSessionId: session.id,
      kind: CommentAnchorKinds.FILE,
      filePath: "src/app.ts",
      body,
    });
    gates.entered.open();
    await gates.release.opened;
  });
}

/**
 * Materialize the session with one store write, then insert the rest of
 * `count` drafts in one statement: the race under test is at the cap, not
 * on the way there.
 */
async function seedDrafts(
  world: World,
  key: ReviewSessionKey,
  count: number,
): Promise<void> {
  await addDraft(world, key, "draft 1");
  const sessions = await internal(world.handle)
    .select({
      id: reviewSession.id,
      installationId: reviewSession.installationId,
    })
    .from(reviewSession)
    .where(
      and(
        eq(reviewSession.briefId, key.briefId),
        eq(reviewSession.reviewerId, key.reviewerId),
      ),
    );
  const session = sessions[0];
  if (session === undefined) {
    throw new Error("no session to seed");
  }

  const drafts = Array.from({ length: count - 1 }, (_, index) => ({
    installationId: session.installationId,
    reviewSessionId: session.id,
    kind: CommentAnchorKinds.FILE,
    filePath: FILE_ANCHOR.file,
    body: `draft ${index + 2}`,
  }));
  await internal(world.handle).insert(reviewDraftComment).values(drafts);
}

async function readDraftBodies(
  world: World,
  key: ReviewSessionKey,
): Promise<string[]> {
  const snapshot = await world.sessions.get(key);
  return (snapshot?.draftComments ?? []).map((row) => row.body);
}

describe.skipIf(databaseUrl === undefined)(
  "session operations on real Postgres",
  () => {
    it("serializes an old tab item edit against two first writers", async () => {
      await runInWorld(async ({ sessions, older, newer }) => {
        const item = {
          id: "selection",
          original: {
            revision: { baseSha: "base", headSha: "head-1", headIndex: 1 },
            target: { kind: "question", id: "keyboard" },
            evidence: ["selection-handler"],
            assumptions: [],
          },
        } as const;
        expect(await sessions.setSavedItem(older, item)).toMatchObject({
          ok: true,
        });

        const [edit, first, second] = await Promise.all([
          sessions.setSavedItem(older, {
            id: item.id,
            expectedVersion: 1,
            wording: "Check the arrow keys",
          }),
          sessions.setOutcome(newer, ReviewOutcomes.COMMENT),
          sessions.setOutcome(newer, ReviewOutcomes.COMMENT),
        ]);
        expect(first.ok && second.ok).toBe(true);
        const acceptedOrFrozen =
          edit.ok || edit.error.code === ReviewSessionErrorCodes.SESSION_FROZEN;
        expect(acceptedOrFrozen).toBe(true);
        const note = edit.ok ? { wording: "Check the arrow keys" } : {};
        const version = edit.ok ? 2 : 1;
        expect(await sessions.listSavedItems(newer)).toMatchObject({
          ok: true,
          value: [{ ...item, ...note, version, status: "provisional" }],
        });
        const clear = { id: item.id, expectedVersion: version };
        const attempts = await Promise.all([
          sessions.clearSavedItem(newer, clear),
          sessions.clearSavedItem(newer, clear),
        ]);
        expect(attempts).toContainEqual({ ok: true, value: version + 1 });
        expect(attempts).toContainEqual(
          expect.objectContaining({
            ok: false,
            error: expect.objectContaining({
              code: ReviewSessionErrorCodes.SAVED_ITEM_CONFLICT,
            }),
          }),
        );
      });
    });

    it("reserves an empty review once across concurrent confirmations", async () => {
      await runInWorld(async (world) => {
        const key = { ...world.newer, account: "reviewer" };
        const preview = await world.attempts.preview(key, () => ({
          ok: true,
          value: {
            body: "Submitted with MergeBrief",
            outcome: ReviewOutcomes.APPROVE,
          },
        }));
        if (!preview.ok) {
          throw new Error("preview refused");
        }
        const { previewId } = preview.value;
        const results = await Promise.all([
          world.attempts.claim(key, previewId),
          world.attempts.claim(key, previewId),
        ]);
        expect(
          results.filter((result) => result.ok && "claim" in result.value),
        ).toHaveLength(1);
        expect(
          results.filter((result) => result.ok && "status" in result.value),
        ).toHaveLength(1);
      });
    });

    it("a write to the previous session waits behind a materialization", async () => {
      await runInWorld(async (world) => {
        const gates = { entered: makeGate(), release: makeGate() };
        await addDraft(world, world.older, "first");
        const holding = holdSessionWrite(world, world.older, "held", gates);
        await gates.entered.opened;

        const materializing = world.sessions.setOutcome(
          world.newer,
          ReviewOutcomes.COMMENT,
        );
        await waitMs(HOLD_MS);
        const late = addDraft(world, world.older, "late");
        const whileHeld = await Promise.race([late, waitMs(HOLD_MS)]);
        gates.release.open();
        await holding;
        await materializing;
        const settled = await late;

        expect(whileHeld).toBe("timer");
        expect(!settled.ok && settled.error.code).toBe(
          ReviewSessionErrorCodes.SESSION_FROZEN,
        );
        expect(await readDraftBodies(world, world.older)).toEqual([
          "first",
          "held",
        ]);
        expect(await readDraftBodies(world, world.newer)).toEqual([
          "first",
          "held",
        ]);
      });
    });

    it("a materialization waits for a write to the previous session", async () => {
      await runInWorld(async (world) => {
        const gates = { entered: makeGate(), release: makeGate() };
        await addDraft(world, world.older, "first");
        const holding = holdSessionWrite(world, world.older, "late", gates);
        await gates.entered.opened;

        const materializing = world.sessions.setOutcome(
          world.newer,
          ReviewOutcomes.COMMENT,
        );
        const whileHeld = await Promise.race([materializing, waitMs(HOLD_MS)]);
        gates.release.open();
        await holding;
        await materializing;

        expect(whileHeld).toBe("timer");
        expect(await readDraftBodies(world, world.newer)).toEqual([
          "first",
          "late",
        ]);
      });
    });

    it("a second write to one session waits for the first", async () => {
      await runInWorld(async (world) => {
        const gates = { entered: makeGate(), release: makeGate() };
        await addDraft(world, world.older, "first");
        const holding = holdSessionWrite(world, world.older, "second", gates);
        await gates.entered.opened;

        const second = addDraft(world, world.older, "third");
        const whileHeld = await Promise.race([second, waitMs(HOLD_MS)]);
        gates.release.open();
        await holding;
        const settled = await second;

        expect(whileHeld).toBe("timer");
        expect(settled.ok).toBe(true);
        expect(await readDraftBodies(world, world.older)).toEqual([
          "first",
          "second",
          "third",
        ]);
      });
    });

    it("two parallel adds one under the draft cap add exactly one", async () => {
      await runInWorld(async (world) => {
        await seedDrafts(world, world.older, DRAFT_CAP - 1);

        const outcomes = await Promise.all(
          [1, 2].map(() => addDraft(world, world.older, "under the cap")),
        );

        const refusals = outcomes.flatMap((outcome) =>
          outcome.ok ? [] : [outcome.error.code],
        );
        expect(refusals).toEqual([ReviewSessionErrorCodes.DRAFT_LIMIT_REACHED]);
        expect(await readDraftBodies(world, world.older)).toHaveLength(
          DRAFT_CAP,
        );
      });
    });
  },
);
