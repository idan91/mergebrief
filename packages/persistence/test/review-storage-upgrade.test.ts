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
  SavedItemStatuses,
  SavedItemTargetKinds,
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
import {
  makeFixture,
  makeFixtureReviewer,
  MIGRATION_REPLAY_TIMEOUT_MS,
} from "./helpers";
import { MIGRATIONS, migrateThrough } from "./migrate-through";
import { insertOldBrief, readOldBrief } from "./old-brief";

const SAVED_ITEM_WRITER_VERSION = 2;
const REVISION = { baseSha: "base", headSha: "head", headIndex: 1 };
const PLACEMENT = {
  revision: REVISION,
  target: { kind: SavedItemTargetKinds.QUESTION, id: "retry-save" },
  evidence: ["chunk:save"],
  assumptions: ["Retries are enabled"],
};
/** A saved item before and after the choice, in the key order it is stored in. */
const PLACED = {
  original: PLACEMENT,
  lastVerified: PLACEMENT,
  status: SavedItemStatuses.ORIGINAL,
  decidedAtRevision: REVISION,
};
// The note tries to look like the key the upgrade removes, and holds an escaped NUL.
const NOTE = { wording: 'Why ,"choice":"revisit" \u0000 here?' };
const RECORDED = { attribution: { recorder: "reviewer" } };
const OLD_ITEMS = [
  { id: "retry", version: 1, body: { ...PLACED, choice: "revisit" } },
  {
    id: "noted",
    version: 4,
    body: { ...PLACED, choice: "enough-for-now", ...NOTE, ...RECORDED },
  },
  { id: "cleared", version: 2, body: undefined },
];
const KEPT_ITEMS = [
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
  const stored = await insertOldBrief(db, {
    ...REVISION,
    installationId: tenant,
    pullRequestId: pull.id,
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
  });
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
  const sessions = createTenantRepository(handle, ctx).reviewSessions;
  expect(await readOldBrief(db, stored.headSha)).toEqual(stored);
  expect(await sessions.get(key)).toEqual(session);

  const writer = { ...key, savedItemWriterVersion: SAVED_ITEM_WRITER_VERSION };
  const { id: sessionId, installationId } = session.session;
  for (const { id, version, body } of OLD_ITEMS) {
    const text = body === undefined ? null : JSON.stringify(body);
    // The table had another name, and rows this old skipped today's clean-up.
    await db.execute(sql`
      insert into review_plan (
        installation_id, review_session_id, plan_id, version, body_version, body
      ) values (${installationId}, ${sessionId}, ${id}, ${version}, 1, ${text})`);
  }

  await migrate(db, { migrationsFolder: MIGRATIONS });
  expect(await sessions.get(writer)).toEqual(session);
  const late = { id: "cleared", original: PLACEMENT };
  expect(await sessions.setSavedItem(writer, late)).toMatchObject({
    ok: false,
    error: { code: "saved-item-conflict" },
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

const REMOTE = {
  reviewId: 83n,
  reviewNodeId: "review-node",
  comments: "[]",
};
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
  const incapable = { ...writer, savedItemWriterVersion: 0 };
  expect(await attempts.claim(incapable, previewId)).toMatchObject({
    ok: false,
    error: { code: "saved-item-incompatible" },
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
    expect(await sessions.listSavedItems(writer)).toEqual({
      ok: true,
      value: KEPT_ITEMS,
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
    ).toEqual({ ...stored, opensAt: null });
    const explanation = await reopened.query(`
    select brief_id::text, source_key from explanation_observation union all
    select brief_id::text, 'attempt' from explanation_attempt union all
    select brief_id::text, 'result' from explanation_result
  `);
    expect(explanation.rows).toEqual([
      { brief_id: String(writer.briefId), source_key: "request" },
    ]);
  },
);
