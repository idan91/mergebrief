import { expect, it, onTestFinished } from "vitest";
import { createGrantAuth } from "../src";
import {
  createExplanationRequests,
  readExplanationJob,
} from "../src/stores/explanation-request";
import type { ExplanationRequestResult } from "../src/stores/explanation-request/types";
import { createPgliteHarness } from "../src/testing";
import { seedExplanationRequest } from "./explanation-fixtures";
import {
  createQueryLog,
  GATE_CTX,
  GATE_HEAD_SHA,
  GATE_REVIEWER,
  GATE_REPO_ID,
  makeGrant,
  makeFixtureReviewer,
  makeFixture,
  recordStatements,
  registerSharedPglite,
} from "./helpers";
const shared = registerSharedPglite();
const enabled = { consumerAvailable: true };
const future = new Date("2099-01-01T00:00:00Z");

function buildConfirmedMerge() {
  const readAt = new Date();
  return {
    baseline: { rowVersion: 0 },
    facts: {
      headSha: GATE_HEAD_SHA,
      repoSlug: "org/repo",
      title: "Request",
      draft: false,
      readAt,
      githubUpdatedAt: readAt,
      githubCreatedAt: new Date("2025-12-01"),
      lifecycle: { state: "merged", closedAt: readAt } as const,
    },
  };
}

function requireReceipt(result: ExplanationRequestResult) {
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
  const { request, requests } = await seedExplanationRequest(shared.handle);
  const disabled = createExplanationRequests(shared.handle, GATE_CTX);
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
      task_identifier: "explanation",
      payload: { version: 1, attempt_id: String(receipt.id) },
      max_attempts: 1,
    },
  ]);
});

it.each([
  [272_000, "explanation"],
  [272_001, "explanation-large"],
])(
  "queues a request stored at %i for a worker that can send it",
  async (inputTokens, task) => {
    const { request, requests } = await seedExplanationRequest(shared.handle);
    const inputs = { ...request.inputs, inputTokens };
    requireReceipt(await requests.request({ ...request, inputs }));
    expect(await readJobs()).toMatchObject([{ task_identifier: task }]);
  },
);

it("joins reviewers while the attempt waits or runs", async () => {
  const { request, requests } = await seedExplanationRequest(shared.handle);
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
  for (const state of ["dispatching", "validating"]) {
    await shared.harness.raw("update explanation_attempt set state=$1", [
      state,
    ]);
    expect(await requests.request(other)).toMatchObject({
      ok: true,
      value: { disposition: "joined", state, id: receipts[0]?.id },
    });
  }
  expect(await readJobs()).toHaveLength(1);
  expect(
    await shared.harness.raw("select * from generation_attempt"),
  ).toHaveLength(0);
});

it.each(["failed", "uncertain"])(
  "starts one new attempt once the last ended %s, however many ask",
  async (state) => {
    const { request, requests } = await seedExplanationRequest(shared.handle);
    const first = requireReceipt(await requests.request(request));
    await shared.harness.raw("update explanation_attempt set state=$1", [
      state,
    ]);
    const again = await Promise.all([
      requests.request(request),
      requests.request(request),
    ]);
    const receipts = again.map(requireReceipt);
    const decisions = receipts.map((item) => item.disposition);
    expect(decisions.toSorted()).toEqual(["joined", "queued"]);
    expect(receipts[0]?.id).toEqual(receipts[1]?.id);
    expect(receipts[0]?.id).not.toEqual(first.id);
    expect(await readJobs()).toHaveLength(2);
    expect(await requests.read(first.id)).toMatchObject({ state });
  },
);

it.each(["dispatching", "validating"])(
  "treats a %s attempt a dead worker left behind as uncertain",
  async (state) => {
    const { request, requests } = await seedExplanationRequest(shared.handle);
    const first = requireReceipt(await requests.request(request));
    const abandon = (minutes: number) =>
      shared.harness.raw(
        `update explanation_attempt
         set state = $1, dispatched_at = clock_timestamp() - make_interval(mins => $2)`,
        [state, minutes],
      );

    await abandon(10);
    expect(await requests.read(first.id)).toMatchObject({ state });
    expect(await requests.request(request)).toMatchObject({
      value: { id: first.id, disposition: "joined" },
    });

    await abandon(16);
    expect(await requests.read(first.id)).toMatchObject({ state: "uncertain" });
    const again = requireReceipt(await requests.request(request));
    expect(again.disposition).toBe("queued");
    expect(again.id).not.toEqual(first.id);
  },
);

it("checks grant and expiry before joining a waiting attempt", async () => {
  const { request, requests } = await seedExplanationRequest(shared.handle);
  expect(await requests.request(request)).toMatchObject({ ok: true });
  const denied = { ok: false, error: "denied" };
  const other = createExplanationRequests(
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
  const { request, requests, pr, repo, store, artifact } =
    await seedExplanationRequest(shared.handle);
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
  const { request, requests } = await seedExplanationRequest(shared.handle);
  const inputs = { ...request.inputs, packet: "raw" };
  expect(await requests.request({ ...request, inputs })).toEqual({
    ok: false,
    error: "invalid",
  });
  await shared.harness.raw("delete from explanation_observation");
  expect(await requests.request(request)).toEqual({
    ok: false,
    error: "stale",
  });
  expect(await readJobs()).toEqual([]);
});

it("resolves a job by id and limits status to permitted readers", async () => {
  const ctx = { ownerUserId: GATE_REVIEWER };
  const { request, requests, target } = await seedExplanationRequest(
    shared.handle,
    ctx,
  );
  const receipt = requireReceipt(await requests.request(request));
  const { id, startedAt } = receipt;
  const stored = await requests.read(id);
  const { reviewerId, grantId, credential, ...details } = request;
  const caller = { origin: "reviewer", reviewerId, grantId, credential };
  expect(stored).toEqual({
    ...details,
    caller,
    ctx,
    id,
    startedAt,
    state: "waiting",
    repoId: GATE_REPO_ID,
    repoSlug: "org/repo",
    prNumber: 7,
    requestKey: expect.any(String),
    sourceIds: [expect.any(String)],
  });
  expect(await readExplanationJob(shared.handle, id)).toEqual(stored);
  const other = createExplanationRequests(shared.handle, {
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
  await shared.harness.raw("delete from explanation_observation");
  expect(await requests.status(target, id, allow)).toBeUndefined();
});

it("locks the sources for a new request but not for a status read", async () => {
  const log = createQueryLog(shared.client);
  const seeded = await seedExplanationRequest(log.handle);
  const { request, requests, target } = seeded;
  const queued = await recordStatements(log, () => requests.request(request));
  const [attempt] = await shared.harness.raw(
    "select id from explanation_attempt",
  );
  const id = BigInt(String(attempt?.["id"]));
  const polled = await recordStatements(log, () =>
    requests.status(target, id, async () => true),
  );
  expect(polled.outcome).toMatchObject({ value: { state: "waiting" } });

  const isSourceRead = (sql: string) =>
    sql.includes('from "explanation_observation"');
  const checks = queued.statements.filter(isSourceRead);
  expect(checks).toEqual([expect.stringContaining("for share")]);
  expect(queued.statements[0]).toBe("begin");
  expect(polled.statements.filter(isSourceRead)).toHaveLength(1);
  expect(polled.statements.join("\n")).not.toMatch(/for (share|update)/);
});

it("reports a request that expired in the queue as failed", async () => {
  const { request, requests, target } = await seedExplanationRequest(
    shared.handle,
  );
  const { id } = requireReceipt(await requests.request(request));
  await shared.harness.raw(
    `update explanation_attempt set
      inputs=jsonb_set(inputs::jsonb,'{expiresAt}','"2001-01-01T00:00:00.000Z"')::text`,
  );
  const allow = async () => true;
  expect(await requests.status(target, id, allow)).toMatchObject({
    state: "failed",
    reason: "timeout",
  });
  const again = requireReceipt(await requests.request(request));
  expect(again.id).not.toBe(id);
});

it("skips unknown stored versions and dispatched jobs", async () => {
  const { request, requests } = await seedExplanationRequest(shared.handle);
  const receipt = requireReceipt(await requests.request(request));
  const { id } = receipt;
  await shared.harness.raw(
    "update explanation_attempt set state='dispatching'",
  );
  expect(await readExplanationJob(shared.handle, id)).toBeUndefined();
  expect(await requests.read(id)).toMatchObject({ id, state: "dispatching" });
  await shared.harness.raw(
    "update explanation_attempt set state='waiting', inputs=jsonb_set(inputs::jsonb,'{version}','2')::text",
  );
  expect(await readExplanationJob(shared.handle, id)).toBeUndefined();
  expect(await requests.read(id)).toBeUndefined();
});

it("keeps a claimed merged job on the same attempt", async () => {
  const { request, requests } = await seedExplanationRequest(shared.handle);
  const merged = { ...request, confirmedMerge: buildConfirmedMerge() };
  const first = requireReceipt(await requests.request(merged));
  await shared.harness.raw(
    "update graphile_worker.jobs set locked_at=now(), attempts=1",
  );
  expect(requireReceipt(await requests.request(request))).toMatchObject({
    id: first.id,
    disposition: "joined",
  });
  expect(await readJobs()).toMatchObject([
    { task_identifier: "explanation-large" },
  ]);
});

it("transfers an unclaimed job under the same attempt after merge", async () => {
  const { request, requests } = await seedExplanationRequest(shared.handle);
  const first = requireReceipt(await requests.request(request));
  const merged = { ...request, confirmedMerge: buildConfirmedMerge() };
  expect(requireReceipt(await requests.request(merged))).toMatchObject({
    id: first.id,
    disposition: "joined",
  });
  expect(await readJobs()).toMatchObject([
    { task_identifier: "explanation-large" },
  ]);
});

it("fences a worker that claims the job during the transfer", async () => {
  const own = await createPgliteHarness();
  onTestFinished(() => own.close());
  const { request, requests } = await seedExplanationRequest(own.handle);
  const first = requireReceipt(await requests.request(request));
  await own.raw(`
    create or replace function graphile_worker.remove_job(job_key text)
    returns graphile_worker.jobs language sql as $$
      update graphile_worker.jobs set locked_at=now(), key=null, attempts=max_attempts
      where key=job_key returning *;
    $$`);
  const merged = { ...request, confirmedMerge: buildConfirmedMerge() };
  const next = requireReceipt(await requests.request(merged));
  expect(next.id).not.toBe(first.id);
  expect(await readExplanationJob(own.handle, first.id)).toBeUndefined();
  expect(await readExplanationJob(own.handle, next.id)).toMatchObject({
    state: "waiting",
  });
});

it("rolls back the attempt when the queue is unavailable", async () => {
  const own = await createPgliteHarness({ graphileStub: false });
  onTestFinished(() => own.close());
  const { requests, request } = await seedExplanationRequest(own.handle);
  await expect(requests.request(request)).rejects.toThrow(
    "graphile_worker.add_job",
  );
  expect(await own.raw("select id from explanation_attempt")).toEqual([]);
});

it("reuses a retained result and never treats a purged one as available", async () => {
  const { request, requests } = await seedExplanationRequest(shared.handle);
  const receipt = requireReceipt(await requests.request(request));
  await shared.harness.raw("update explanation_attempt set state='completed'");
  await shared.harness
    .raw(`insert into explanation_result(installation_id,pull_request_id,brief_id,attempt_id,body_version,body)
    select installation_id,pull_request_id,brief_id,id,1,'{}' from explanation_attempt`);
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { disposition: "reused", id: receipt.id },
  });
  await shared.harness.raw("delete from explanation_result");
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { disposition: "queued" },
  });
});

it("replaces a stranded count only on fresh confirmation after expiry", async () => {
  const { request, requests } = await seedExplanationRequest(shared.handle);
  const first = requireReceipt(await requests.request(request));
  await shared.harness.raw(
    `update explanation_attempt set run_id=gen_random_uuid(),
      inputs=jsonb_set(inputs::jsonb,'{expiresAt}','"2001-01-01T00:00:00.000Z"')::text
      where id=$1`,
    [String(first.id)],
  );
  const next = requireReceipt(await requests.request(request));
  expect(next.disposition).toBe("queued");
  expect(next.id).not.toBe(first.id);
  expect(await requests.read(first.id)).toMatchObject({ state: "failed" });
});

const AGED =
  "update explanation_attempt set created_at=now()-interval '11 minutes'";

function allowReader() {
  return Promise.resolve(true);
}

it.each([
  ["held by a dead worker", "set locked_at=now()-interval '11 minutes'"],
  ["spent", "set attempts=max_attempts"],
  ["gone", "set key=null"],
])("replaces a waiting attempt whose job is %s", async (_name, change) => {
  const seeded = await seedExplanationRequest(shared.handle);
  const { request, requests, target } = seeded;
  const first = requireReceipt(await requests.request(request));
  await shared.harness.raw(AGED);
  await shared.harness.raw(`update graphile_worker.jobs ${change}`);

  expect(await requests.status(target, first.id, allowReader)).toMatchObject({
    state: "failed",
    reason: "timeout",
  });
  const next = requireReceipt(await requests.request(request));
  expect(next.disposition).toBe("queued");
  expect(next.id).not.toBe(first.id);
  expect(await requests.read(first.id)).toMatchObject({ state: "failed" });
});

it.each([
  ["waits its turn", AGED, "set run_at=now()"],
  ["is running", AGED, "set locked_at=now(), attempts=1"],
  ["may run in the brief's own job", "select 1", "set attempts=max_attempts"],
])("joins a waiting attempt that %s", async (_name, age, change) => {
  const seeded = await seedExplanationRequest(shared.handle);
  const { request, requests, target } = seeded;
  const first = requireReceipt(await requests.request(request));
  await shared.harness.raw(age);
  await shared.harness.raw(`update graphile_worker.jobs ${change}`);

  expect(await requests.status(target, first.id, allowReader)).toMatchObject({
    state: "waiting",
  });
  expect(requireReceipt(await requests.request(request))).toMatchObject({
    id: first.id,
    disposition: "joined",
  });
});

it.each(["dispatching", "validating"])(
  "never replaces an attempt that is %s, whatever became of its job",
  async (state) => {
    const { request, requests } = await seedExplanationRequest(shared.handle);
    const first = requireReceipt(await requests.request(request));
    await shared.harness.raw(AGED);
    await shared.harness.raw(
      `update explanation_attempt set state='${state}', dispatched_at=now()`,
    );
    await shared.harness.raw("update graphile_worker.jobs set key=null");
    expect(requireReceipt(await requests.request(request))).toMatchObject({
      id: first.id,
      disposition: "joined",
    });
  },
);
