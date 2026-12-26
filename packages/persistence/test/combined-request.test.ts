import { createHash, randomUUID } from "node:crypto";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { PrStates } from "types/pull-requests";
import { expect, it, onTestFinished } from "vitest";
import {
  createArtifactStore,
  createCombinedHistory,
  createGrantAuth,
  createTenantRepository,
  type ScopeContext,
} from "../src";
import {
  createCombinedRequests,
  readCombinedJob,
} from "../src/stores/combined-request";
import type { CombinedRequestResult } from "../src/stores/combined-request/types";
import { createPgliteHarness } from "../src/testing";
import {
  GATE_CTX,
  GATE_HEAD_SHA,
  GATE_REPO_ID,
  GATE_REVIEWER,
  makeGrant,
  makeFixtureReviewer,
  makeFixture,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();
const enabled = { consumerAvailable: true };
const baseSha = "a".repeat(40);
const headSha = GATE_HEAD_SHA;
const body = '{"pr":{"title":"Request","description":"Keep rows"}}';
const future = new Date("2099-01-01T00:00:00Z");

async function seedRequest(
  ctx: ScopeContext = GATE_CTX,
  handle = shared.handle,
) {
  const repo = createTenantRepository(handle, ctx);
  const pr = {
    repoId: GATE_REPO_ID,
    repoSlug: "org/repo",
    prNumber: 7,
    state: PrStates.OPEN,
    baseSha,
    liveRead: { readAt: new Date(), headSha },
  };
  const { id: pullRequestId } = await repo.pullRequests.upsert(pr);
  const store = createArtifactStore(handle, ctx);
  const artifact = {
    pullRequestId,
    baseSha,
    headSha,
    body,
    headIndex: 1,
    commitCount: 1,
    provider: "anthropic",
    model: "opus",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    usedGroupIds: [],
  };
  const { id: briefId } = await store.briefs.write(artifact);
  const target = { pullRequestId, briefId };
  const history = createCombinedHistory(handle, ctx);
  await history.observeDiscussion(artifact, [
    { reference: "review:7", text: "Note", limited: false },
  ]);
  const observations = await history.observations(target, async () => true);
  const inputs = {
    baseSha,
    headSha,
    mergeBaseSha: baseSha,
    briefDigest: createHash("sha256").update(body).digest("hex"),
    packetDigest: "1".repeat(64),
    configurationDigest: "2".repeat(64),
    promptDigest: "3".repeat(64),
    filterDigest: "4".repeat(64),
    settingsRevision: "4",
    connectionId: randomUUID(),
    inputTokens: 100,
    maxOutputTokens: 200,
    timeoutMs: 5000,
    reservedMicros: 9,
    update: false,
    sources: observations.map(({ kind, reference, version }) => ({
      kind,
      reference,
      version,
    })),
  };
  const reviewerId = GATE_REVIEWER;
  const grant = await makeGrant(handle, reviewerId, future);
  const request = {
    ...target,
    reviewerId,
    grantId: grant.id,
    inputs,
    expiresAt: future,
  };
  const requests = createCombinedRequests(handle, ctx, enabled);
  return { request, requests, target, repo, pr, store, artifact, history };
}

function requireReceipt(result: CombinedRequestResult) {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}

function readJobs() {
  return shared.harness.raw(
    "select task_identifier, payload, max_attempts from graphile_worker.jobs",
  );
}

it("queues one versioned id only after consumer availability is confirmed", async () => {
  const { request, requests } = await seedRequest();
  const disabled = createCombinedRequests(shared.handle, GATE_CTX);
  expect(await disabled.request(request)).toEqual({
    ok: false,
    error: "disabled",
  });
  expect(await readJobs()).toEqual([]);

  const receipt = requireReceipt(await requests.request(request));
  expect(receipt).toMatchObject({
    disposition: "queued",
    state: "waiting",
  });
  expect(await readJobs()).toEqual([
    {
      task_identifier: "combined",
      payload: { version: 1, attempt_id: String(receipt.id) },
      max_attempts: 1,
    },
  ]);
});

it("joins reviewers without requeueing an uncertain dispatch", async () => {
  const { request, requests } = await seedRequest();
  const reviewerId = makeFixtureReviewer();
  const grant = await makeGrant(shared.handle, reviewerId, future);
  const other = {
    ...request,
    reviewerId,
    grantId: grant.id,
    expiresAt: new Date("2098-01-01"),
    inputs: { ...request.inputs, sources: request.inputs.sources.toReversed() },
  };
  const results = await Promise.all([
    requests.request(request),
    requests.request(other),
  ]);
  const receipts = results.map(requireReceipt);
  const decisions = receipts.map((item) => item.disposition);
  expect(decisions.toSorted()).toEqual(["joined", "queued"]);
  expect(receipts[0]?.id).toEqual(receipts[1]?.id);
  expect(await readJobs()).toHaveLength(1);
  await shared.harness.raw("update combined_attempt set state='uncertain'");
  await shared.harness.raw("delete from graphile_worker.jobs");
  expect(await requests.request(other)).toMatchObject({
    ok: true,
    value: { disposition: "joined", state: "uncertain", id: receipts[0]?.id },
  });
  expect(await readJobs()).toHaveLength(0);
  expect(
    await shared.harness.raw("select * from generation_attempt"),
  ).toHaveLength(0);
});

it("checks grant and expiry before joining a waiting attempt", async () => {
  const { request, requests } = await seedRequest();
  expect(await requests.request(request)).toMatchObject({ ok: true });
  const denied = { ok: false, error: "denied" };
  const other = createCombinedRequests(
    shared.handle,
    makeFixture().ctx,
    enabled,
  );
  expect(await other.request(request)).toEqual(denied);
  const impostor = { ...request, reviewerId: makeFixtureReviewer() };
  const expired = { ...request, expiresAt: new Date(0) };
  expect(await requests.request(impostor)).toEqual(denied);
  expect(await requests.request(expired)).toEqual({
    ok: false,
    error: "stale",
  });
  const auth = createGrantAuth(shared.handle);
  await auth.retireGrant(request.grantId, new Date());
  expect(await requests.request(request)).toEqual(denied);
  expect(await readJobs()).toHaveLength(1);
});

it("refuses a changed head, retarget or rewritten Brief before enqueue", async () => {
  const { request, requests, pr, repo, store, artifact } = await seedRequest();
  const stale = { ok: false, error: "stale" };
  await repo.pullRequests.upsert({
    ...pr,
    liveRead: { readAt: new Date(), headSha: "new" },
  });
  expect(await requests.request(request)).toEqual(stale);
  await repo.pullRequests.upsert({ ...pr, baseSha: "other" });
  expect(await requests.request(request)).toEqual(stale);
  await repo.pullRequests.upsert(pr);
  await store.briefs.write({
    ...artifact,
    body: '{"pr":{"title":"Changed","description":""}}',
  });
  expect(await requests.request(request)).toEqual(stale);
  expect(await readJobs()).toEqual([]);
});

it("refuses erased sources and raw packet material", async () => {
  const { request, requests, history } = await seedRequest();
  const inputs = { ...request.inputs, packet: "raw" };
  expect(await requests.request({ ...request, inputs })).toEqual({
    ok: false,
    error: "invalid",
  });
  await history.eraseSource(request.pullRequestId, "request");
  expect(await requests.request(request)).toEqual({
    ok: false,
    error: "stale",
  });
  expect(await readJobs()).toEqual([]);
});

it("resolves a job by id and limits status to permitted readers", async () => {
  const ctx = { ownerUserId: GATE_REVIEWER };
  const { request, requests, target, history } = await seedRequest(ctx);
  const receipt = requireReceipt(await requests.request(request));
  const { id, startedAt } = receipt;
  const stored = await requests.read(id);
  expect(stored).toEqual({
    ...request,
    ctx,
    id,
    startedAt,
    state: "waiting",
    repoId: GATE_REPO_ID,
    repoSlug: "org/repo",
    prNumber: 7,
    requestKey: expect.any(String),
  });
  expect(await readCombinedJob(shared.handle, id)).toEqual(stored);
  const other = createCombinedRequests(shared.handle, {
    ownerUserId: makeFixtureReviewer(),
  });
  const allow = async () => true;
  expect(await other.read(id)).toBeUndefined();
  expect(await other.status(target, id, allow)).toBeUndefined();
  expect(await requests.status(target, id, async () => false)).toBeUndefined();
  expect(await requests.status(target, id, allow)).toEqual({
    id,
    startedAt,
    state: "waiting",
  });
  await history.eraseSource(target.pullRequestId, "request");
  expect(await requests.status(target, id, allow)).toBeUndefined();
});

it("skips unknown stored versions and dispatched jobs", async () => {
  const { request, requests } = await seedRequest();
  const receipt = requireReceipt(await requests.request(request));
  const { id } = receipt;
  await shared.harness.raw("update combined_attempt set state='dispatching'");
  expect(await readCombinedJob(shared.handle, id)).toBeUndefined();
  expect(await requests.read(id)).toMatchObject({ id, state: "dispatching" });
  await shared.harness.raw(
    "update combined_attempt set state='waiting', inputs=jsonb_set(inputs::jsonb,'{version}','2')::text",
  );
  expect(await readCombinedJob(shared.handle, id)).toBeUndefined();
  expect(await requests.read(id)).toBeUndefined();
});

it("rolls back the attempt when the queue is unavailable", async () => {
  const own = await createPgliteHarness({ graphileStub: false });
  onTestFinished(() => own.close());
  const { requests, request } = await seedRequest(GATE_CTX, own.handle);
  await expect(requests.request(request)).rejects.toThrow(
    "graphile_worker.add_job",
  );
  expect(await own.raw("select id from combined_attempt")).toEqual([]);
});

it("reuses a retained result and never treats a purged one as available", async () => {
  const { request, requests } = await seedRequest();
  const receipt = requireReceipt(await requests.request(request));
  await shared.harness.raw("update combined_attempt set state='completed'");
  await shared.harness
    .raw(`insert into combined_result(installation_id,pull_request_id,brief_id,attempt_id,body_version,body)
    select installation_id,pull_request_id,brief_id,id,1,'{}' from combined_attempt`);
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { disposition: "reused", id: receipt.id },
  });
  await shared.harness.raw("delete from combined_result");
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { disposition: "queued" },
  });
});
