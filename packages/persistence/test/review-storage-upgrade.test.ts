import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { sql } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import {
  CommentAnchorKinds,
  PrStates,
  ReviewOutcomes,
  ReviewPlanStatuses,
  ReviewPlanTargetKinds,
} from "types";
import { expect, it, onTestFinished, vi } from "vitest";
import { fromDrizzle } from "../src/db/handle";
import {
  createArtifactStore,
  createReviewAttempts,
  createTenantRepository,
  PUBLISH_CLAIM_LEASE_MS,
  ReviewAttemptStatuses,
  type ReviewAttemptKey,
  type ReviewAttempts,
} from "../src";
import { brief } from "../src/schema/brief";
import { reviewPlan } from "../src/schema/review-plan";
import {
  makeFixture,
  makeFixtureReviewer,
  MIGRATION_REPLAY_TIMEOUT_MS,
} from "./helpers";
import { MIGRATIONS, migrateThrough } from "./migrate-through";

const PLAN_WRITER_VERSION = 2;
const REVISION = { baseSha: "base", headSha: "head", headIndex: 1 };
const PLACEMENT = {
  revision: REVISION,
  target: { kind: ReviewPlanTargetKinds.QUESTION, id: "retry-save" },
  evidence: ["chunk:save"],
  assumptions: ["Retries are enabled"],
};
/** A saved item before and after the choice, in the key order it is stored in. */
const PLACED = {
  original: PLACEMENT,
  lastVerified: PLACEMENT,
  status: ReviewPlanStatuses.ORIGINAL,
  decidedAtRevision: REVISION,
};
// The note tries to look like the key the upgrade removes, and holds an escaped NUL.
const NOTE = { wording: 'Why ,"choice":"revisit" \u0000 here?' };
const RECORDED = { attribution: { recorder: "reviewer" } };
const OLD_PLANS = [
  { planId: "retry", version: 1, body: { ...PLACED, choice: "revisit" } },
  {
    planId: "noted",
    version: 4,
    body: { ...PLACED, choice: "enough-for-now", ...NOTE, ...RECORDED },
  },
  { planId: "cleared", version: 2, body: undefined },
];
const KEPT_PLANS = [
  { id: "retry", version: 1, ...PLACED },
  { id: "noted", version: 4, ...PLACED, ...NOTE, ...RECORDED },
];

async function seedOrdinaryReview(db: PgliteDatabase) {
  const { ctx, repoId, tenant } = makeFixture();
  const handle = fromDrizzle(db);
  const repo = createTenantRepository(handle, ctx);
  const pull = await repo.pullRequests.upsert({
    repoId,
    prNumber: 1,
    repoSlug: "acme/widgets",
    state: PrStates.OPEN,
  });

  // The current Brief writer also records a request, which has no table yet.
  const [stored] = await db
    .insert(brief)
    .values({
      ...REVISION,
      installationId: tenant,
      pullRequestId: pull.id,
      commitCount: 1,
      provider: "anthropic",
      model: "test",
      effort: "high",
      usedGroupIds: [],
      bodyVersion: STORED_BODY_VERSION,
      body: JSON.stringify(
        {
          pr: { title: "Retry saves", description: "Keep unsent work" },
          changeGroups: [],
          chunks: [{ id: "save", file: "save.ts" }],
        },
        undefined,
        2,
      ),
    })
    .returning();
  expect.assert(stored);
  const key = {
    briefId: stored.id,
    reviewerId: makeFixtureReviewer(),
    account: "reviewer",
  };
  const sessions = repo.reviewSessions;
  const draft = await sessions.addDraft(key, {
    anchor: { kind: CommentAnchorKinds.FILE, file: "save.ts" },
    body: "What happens on retry?",
  });
  expect.assert(draft.ok);
  const session = await sessions.get(key);
  expect.assert(session);
  return { ctx, key, stored, session, draftId: draft.value.id };
}

async function upgradeOrdinaryReview() {
  const dir = await mkdtemp(join(tmpdir(), "review-upgrade-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const data = join(dir, "data");
  const client = await PGlite.create(data);
  onTestFinished(async () => {
    if (!client.closed) {
      await client.close();
    }
  });
  const db = drizzle(client);
  await migrateThrough(db, "0013_connection_github");
  const { ctx, key, stored, session, draftId } = await seedOrdinaryReview(db);
  await migrateThrough(db, "0015_private_review");

  const handle = fromDrizzle(db);
  const { briefs } = createArtifactStore(handle, ctx);
  const sessions = createTenantRepository(handle, ctx).reviewSessions;
  expect(
    await briefs.get(stored.pullRequestId, stored.baseSha, stored.headSha),
  ).toEqual(stored);
  expect(await sessions.get(key)).toEqual(session);

  const writer = { ...key, planWriterVersion: PLAN_WRITER_VERSION };
  await db.insert(reviewPlan).values(
    OLD_PLANS.map(({ planId, version, body }) => ({
      installationId: session.session.installationId,
      reviewSessionId: session.session.id,
      planId,
      version,
      bodyVersion: 1,
      // A bare SQL value skips the clean-up a write does, as rows older than it did.
      body: body === undefined ? null : sql`${JSON.stringify(body)}`,
    })),
  );

  await migrate(db, { migrationsFolder: MIGRATIONS });
  expect(await sessions.get(writer)).toEqual(session);
  const late = { id: "cleared", original: PLACEMENT };
  expect(await sessions.setPlan(writer, late)).toMatchObject({
    ok: false,
    error: { code: "plan-conflict" },
  });
  return {
    data,
    client,
    handle,
    ctx,
    writer,
    draftId,
    stored,
  };
}

const REMOTE = { reviewId: 83n, reviewNodeId: "review-node" };
const CONTENT = {
  outcome: ReviewOutcomes.COMMENT,
  body: "Submitted with MergeBrief",
};

async function dispatchReview(
  attempts: ReviewAttempts,
  writer: ReviewAttemptKey,
) {
  const preview = await attempts.preview(writer, () => ({
    ok: true,
    value: CONTENT,
  }));
  expect.assert(preview.ok);
  const { previewId } = preview.value;
  const incapable = { ...writer, planWriterVersion: 0 };
  expect(await attempts.claim(incapable, previewId)).toMatchObject({
    ok: false,
    error: { code: "plan-incompatible" },
  });

  const reserved = await attempts.claim(writer, previewId);
  expect.assert(reserved.ok && "claim" in reserved.value);
  const { claim } = reserved.value.claim;
  expect(await attempts.pending(writer, claim, REMOTE)).toBe(true);
  const outgoing = { body: CONTENT.body, comments: "[]" };
  expect(await attempts.dispatch(writer, claim, outgoing)).toBe(true);
  return { claim, previewId, incapable };
}

it(
  "keeps drafts and saved items, holds unconfirmed reviews past restart",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { data, client, handle, ctx, writer, draftId, stored } =
      await upgradeOrdinaryReview();
    const attempts = createReviewAttempts(handle, ctx);
    const { claim, previewId, incapable } = await dispatchReview(
      attempts,
      writer,
    );
    await client.close();

    const reopened = await PGlite.create(data);
    onTestFinished(() => reopened.close());
    const db = drizzle(reopened);
    await migrate(db, { migrationsFolder: MIGRATIONS });
    const resumed = fromDrizzle(db);
    const sessions = createTenantRepository(resumed, ctx).reviewSessions;
    const recovered = createReviewAttempts(resumed, ctx);
    vi.setSystemTime(Date.now() + PUBLISH_CLAIM_LEASE_MS);
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const held = { ok: false, error: { code: "draft-publish-in-doubt" } };
    expect(await sessions.releaseClaim(incapable, { claim })).toMatchObject(
      held,
    );
    expect(await sessions.deleteDraft(incapable, draftId)).toMatchObject(held);
    expect(
      await sessions.setChunkRead(writer, { chunkId: "save", read: true }),
    ).toMatchObject({ ok: true });
    expect(await sessions.get(writer)).toMatchObject({
      draftComments: [
        { id: draftId, publishClaim: claim, body: "What happens on retry?" },
      ],
      readMarks: [{ chunkId: "save" }],
    });
    expect(await sessions.listPlans(writer)).toEqual({
      ok: true,
      value: KEPT_PLANS,
    });

    expect(await recovered.progress(writer, previewId)).toEqual({
      confirmed: false,
      deliveryUncertain: true,
      requiresNewPreview: false,
      reviewId: REMOTE.reviewId,
    });
    const replacement = await recovered.preview(writer, () => ({
      ok: true,
      value: CONTENT,
    }));
    expect(replacement).toMatchObject(held);
    const retry = await recovered.claim(writer, previewId);
    expect(retry).toMatchObject({
      ok: true,
      value: {
        ...REMOTE,
        previewId,
        publishClaim: claim,
        status: ReviewAttemptStatuses.DISPATCHED,
      },
    });
    expect(retry).not.toHaveProperty("value.claim");
    expect(await recovered.shared(writer.briefId)).toEqual([]);
    const { briefs } = createArtifactStore(resumed, ctx);
    expect(
      await briefs.get(stored.pullRequestId, stored.baseSha, stored.headSha),
    ).toEqual(stored);
    const combined = await reopened.query(`
    select brief_id::text, source_key from combined_observation union all
    select brief_id::text, 'attempt' from combined_attempt union all
    select brief_id::text, 'result' from combined_result
  `);
    expect(combined.rows).toEqual([
      { brief_id: String(writer.briefId), source_key: "request" },
    ]);
  },
);
