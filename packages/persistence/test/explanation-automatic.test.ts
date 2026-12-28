import { hash } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  EXPLANATION_SETTING_KEY,
  ExplanationModes,
  type ExplanationPolicy,
} from "brief-core/explanation-policy";
import { ExplanationAttemptStates } from "types/explanation";
import { expect, it } from "vitest";
import {
  canReadExplanationJob,
  ExplanationOrigins,
  createGenerationProjection,
  createSessionAuth,
  type AppDatabase,
  type ScopeContext,
} from "../src";
import { internal } from "../src/db/handle";
import { generationAttempt } from "../src/schema/generation-attempt";
import {
  hasAutomaticExplanation,
  queueAutomaticExplanation,
} from "../src/stores/explanation-automatic";
import { finishExplanation } from "../src/stores/explanation-completion";
import {
  claimExplanationMeasurement,
  dispatchExplanation,
} from "../src/stores/explanation-dispatch";
import { readExplanationJob } from "../src/stores/explanation-request";
import { setTestDailyCap } from "../src/testing";
import { seedExplanationRequest } from "./explanation-fixtures";
import {
  GATE_CTX,
  GATE_REPO_ID,
  GATE_REVIEWER,
  makeBriefTarget,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();
const route = {
  provider: "openai",
  model: "gpt-6.3-astra",
  effort: "medium",
} as const;
const automatic: ExplanationPolicy = {
  mode: ExplanationModes.AUTOMATIC,
  allRepositories: false,
  repositories: [String(GATE_REPO_ID)],
  route,
};

async function savePolicy(policy: ExplanationPolicy) {
  const value = JSON.stringify(policy);
  await internal(shared.handle).execute(
    sql`insert into instance_setting(key,value,changed_at_revision)
      values (${EXPLANATION_SETTING_KEY},${value},4)
      on conflict(key) do update set value=excluded.value`,
  );
}

async function openAutomatic(
  policy = automatic,
  ctx: ScopeContext = GATE_CTX,
  handle: AppDatabase = shared.handle,
) {
  const seeded = await seedExplanationRequest(handle, ctx);
  const { pullRequestId, briefId, inputs, expiresAt } = seeded.request;
  const db = internal(handle);
  await db.execute(
    sql`insert into instance_revision(id,revision) values (true,4) on conflict(id) do update set revision=4`,
  );
  await db.execute(
    sql`insert into connection(id,type,host,state,sealed_secret,key_ref,last_four) values (${inputs.connectionId},'openai','api.openai.com','active','dummy','local','test')`,
  );
  await savePolicy(policy);
  const projection = createGenerationProjection(handle, ctx);
  const target = makeBriefTarget(pullRequestId, inputs.headSha);
  await projection.upsertPending(target);

  const input = { pullRequestId, briefId, inputs, expiresAt };
  return {
    ...seeded,
    input,
    queue: () => queueAutomaticExplanation(handle, ctx, input),
    chargeBrief: () =>
      projection.chargeRun({
        target,
        from: new Date("2000-01-01"),
        to: new Date("2100-01-01"),
        settingsRevision: 4n,
        runModel: route,
      }),
  };
}

async function openQueued() {
  const opened = await openAutomatic();
  const receipt = await opened.queue();
  if (!receipt.ok) {
    throw new Error(receipt.error);
  }
  const row = await readExplanationJob(shared.handle, receipt.value.id);
  if (!row) {
    throw new Error("No waiting attempt");
  }
  return { ...opened, row, id: receipt.value.id };
}

function countCharges() {
  return internal(shared.handle).$count(generationAttempt);
}

function readAttempts() {
  return shared.harness.raw(
    "select origin,reviewer_id,state from explanation_attempt order by id",
  );
}

it("queues one attempt that names no reviewer, grant or credential", async () => {
  const { row } = await openQueued();
  expect(row.caller).toEqual({ origin: ExplanationOrigins.AUTOMATIC });
  expect(await readAttempts()).toEqual([
    { origin: "automatic", reviewer_id: null, state: "waiting" },
  ]);
  const [stored] = await shared.harness.raw(
    "select inputs from explanation_attempt",
  );
  expect(JSON.stringify(stored)).not.toMatch(/grantId|credential|reviewer/);
});

it("refuses an automatic explanation when the pull request has merged", async () => {
  const { queue } = await openAutomatic();
  await shared.harness.raw(
    "update pull_request set state='merged', closed_at=now()",
  );
  expect(await queue()).toEqual({ ok: false, error: "stale" });
  expect(await readAttempts()).toEqual([]);
  expect(await countCharges()).toBe(0);
});

it("replaces a waiting automatic explanation once after merge", async () => {
  const { requests, request, row, id } = await openQueued();
  const session = await createSessionAuth(shared.handle).createSession({
    sessionTokenHash: "a".repeat(64),
    reviewerId: request.reviewerId,
    reviewerLogin: "reviewer",
    grantId: request.grantId,
    expiresAt: request.expiresAt,
  });
  const confirmed = {
    ...request,
    credential: { channel: "cookie", id: session.id } as const,
  };
  const measurement = await claimExplanationMeasurement(shared.handle, row);
  expect.assert(measurement);
  await shared.harness.raw(
    "update pull_request set state='merged', closed_at=now()",
  );
  const [first, second] = await Promise.all([
    requests.request(confirmed),
    requests.request(confirmed),
  ]);
  expect.assert(first.ok && second.ok);
  expect(first.value.id).not.toBe(id);
  expect(second.value.id).toBe(first.value.id);
  expect(
    [first.value.disposition, second.value.disposition].toSorted(),
  ).toEqual(["joined", "queued"]);
  expect(await requests.read(id)).toMatchObject({
    state: "failed",
    reason: "stale",
  });
  expect(await readExplanationJob(shared.handle, id)).toBeUndefined();
  expect(
    await dispatchExplanation(shared.handle, row, measurement),
  ).toMatchObject({ ok: false });
  expect(await countCharges()).toBe(0);

  const replacement = await readExplanationJob(shared.handle, first.value.id);
  expect.assert(replacement);
  expect(replacement.caller).toMatchObject({
    origin: ExplanationOrigins.REVIEWER,
    credential: confirmed.credential,
  });
  const send = (mergedAtRead: boolean) =>
    dispatchExplanation(
      shared.handle,
      replacement,
      undefined,
      undefined,
      mergedAtRead,
    );
  expect(await send(false)).toMatchObject({ ok: false });
  expect(await send(true)).toMatchObject({
    ok: true,
  });
  expect(await countCharges()).toBe(1);
});

it("keeps an automatic explanation already dispatched before merge", async () => {
  const { requests, request, row, id } = await openQueued();
  expect(await dispatchExplanation(shared.handle, row)).toMatchObject({
    ok: true,
  });
  await shared.harness.raw(
    "update pull_request set state='merged', closed_at=now()",
  );
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { id, disposition: "joined", state: "dispatching" },
  });
  expect(await countCharges()).toBe(1);
});

it("charges one run for an attempt no session stands behind", async () => {
  const { row } = await openQueued();
  await shared.harness.raw("delete from auth_session");
  expect(await canReadExplanationJob(shared.handle, row)).toBe(true);
  const measurement = await claimExplanationMeasurement(shared.handle, row);
  expect(measurement).toBeTypeOf("string");
  const dispatched = await dispatchExplanation(shared.handle, row, measurement);
  expect(dispatched).toEqual({ ok: true, value: expect.any(String) });
  expect(await countCharges()).toBe(1);
});

const HELD_BACK_SECONDS = 180;
const FALLBACK_MARGIN_SECONDS = 5;

function readJobs() {
  return shared.harness.raw(
    "select key, priority, attempts, run_at > now() as later from graphile_worker.jobs order by id",
  );
}

it("holds its job back for the caller that runs the attempt itself", async () => {
  const { input } = await openAutomatic();
  const queued = await queueAutomaticExplanation(
    shared.handle,
    GATE_CTX,
    input,
    HELD_BACK_SECONDS,
  );
  expect.assert(queued.ok);
  expect(await readJobs()).toMatchObject([
    { key: `explanation:${queued.value.id}`, later: true },
  ]);
});

it.each([
  ["ordinary", { inputTokens: 100 }],
  ["large", { inputTokens: 272_001 }],
  ["split", { inputTokens: 272_001, parts: 20, timeoutMs: 600_000 }],
] as const)(
  "joins a measured %s attempt after its fallback job is gone",
  async (_size, packet) => {
    const { input, request, requests } = await openAutomatic();
    const inputs = { ...input.inputs, ...packet };
    const queued = await queueAutomaticExplanation(
      shared.handle,
      GATE_CTX,
      { ...input, inputs },
      HELD_BACK_SECONDS,
    );
    expect.assert(queued.ok);
    const { id } = queued.value;
    const row = await readExplanationJob(shared.handle, id);
    expect.assert(row);
    const measurement = await claimExplanationMeasurement(shared.handle, row);
    expect.assert(measurement);
    expect(
      await claimExplanationMeasurement(shared.handle, row),
    ).toBeUndefined();
    await shared.harness.raw(
      "update explanation_attempt set created_at=now()-make_interval(secs => $1)",
      [HELD_BACK_SECONDS + FALLBACK_MARGIN_SECONDS],
    );
    await shared.harness.raw("delete from graphile_worker.jobs");

    const confirmed = await requests.request({ ...request, inputs });
    expect(confirmed).toMatchObject({
      ok: true,
      value: { id, disposition: "joined" },
    });
    expect(await readJobs()).toEqual([]);
    expect(await readAttempts()).toHaveLength(1);
    expect(await countCharges()).toBe(0);
  },
);

it("queues its job behind every brief", async () => {
  const { requests, request, id } = await openQueued();
  const key = `explanation:${id}`;
  expect(await readJobs()).toMatchObject([{ key, priority: 10 }]);
  await shared.harness.raw("update explanation_attempt set state='failed'");
  const own = await requests.request(request);
  expect.assert(own.ok);
  expect(await readJobs()).toMatchObject([
    { key, priority: 10 },
    { key: `explanation:${own.value.id}`, priority: 0 },
  ]);
});

it("moves up to normal priority once a reviewer asks for it", async () => {
  const { requests, request, queue } = await openQueued();
  await shared.harness.raw(
    "update graphile_worker.jobs set run_at = now() + interval '1 hour'",
  );
  await queue();
  expect(await readJobs()).toMatchObject([{ priority: 10 }]);
  await requests.request(request);
  expect(await readJobs()).toMatchObject([{ priority: 0, later: true }]);
});

it.each([
  ["running", "locked_at = now()"],
  ["spent", "attempts = max_attempts"],
])("leaves a %s job as it is", async (_name, change) => {
  const { requests, request } = await openQueued();
  await shared.harness.raw(`update graphile_worker.jobs set ${change}`);
  const before = await readJobs();
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { disposition: "joined" },
  });
  expect(await readJobs()).toEqual(before);
});

it.each([
  ["off", { ...automatic, mode: ExplanationModes.OFF }],
  ["on demand", { ...automatic, mode: ExplanationModes.ON_DEMAND }],
  ["not covering the repository", { ...automatic, repositories: ["999"] }],
])("queues nothing while the policy is %s", async (_name, policy) => {
  const { queue } = await openAutomatic(policy);
  expect(await queue()).toEqual({ ok: false, error: "disabled" });
  expect(await readAttempts()).toEqual([]);
});

it.each([
  ["turned off", { ...automatic, mode: ExplanationModes.OFF }],
  ["moved to on demand", { ...automatic, mode: ExplanationModes.ON_DEMAND }],
  ["narrowed to others", { ...automatic, repositories: ["999"] }],
])("stops a waiting attempt once the policy is %s", async (_name, policy) => {
  const { row } = await openQueued();
  // The revision stays put, so only the locked policy itself can refuse.
  await savePolicy(policy);
  expect(await claimExplanationMeasurement(shared.handle, row)).toBeUndefined();
  expect(await dispatchExplanation(shared.handle, row)).toEqual({
    ok: false,
    error: "refused",
  });
  expect(await countCharges()).toBe(0);
});

it("queues nothing for a pull request without an installation", async () => {
  const ctx = { ownerUserId: GATE_REVIEWER };
  const { queue } = await openAutomatic(automatic, ctx);
  expect(await queue()).toEqual({ ok: false, error: "denied" });
  expect(await readAttempts()).toEqual([]);
});

it("queues once for a Brief however often it settles", async () => {
  const { queue, target } = await openQueued();
  const check = () => hasAutomaticExplanation(shared.handle, GATE_CTX, target);
  expect(await check()).toBe(true);
  const duplicate = { ok: false, error: "duplicate" };
  expect(await queue()).toEqual(duplicate);
  await shared.harness.raw("update explanation_attempt set state='failed'");
  expect(await queue()).toEqual(duplicate);
  await shared.harness.raw(
    "update explanation_attempt set request_key='another settings revision'",
  );
  expect(await queue()).toEqual(duplicate);
  expect(await readAttempts()).toHaveLength(1);
});

it("queues again once the same pair holds a rewritten Brief", async () => {
  const { input, store, artifact } = await openQueued();
  const body = '{"pr":{"title":"Request","description":"Keep rows"},"next":1}';
  await store.briefs.write({ ...artifact, body });
  const check = hasAutomaticExplanation(shared.handle, GATE_CTX, input);
  expect(await check).toBe(false);
  const inputs = { ...input.inputs, briefDigest: hash("sha256", body) };
  const next = { ...input, inputs };
  expect(
    await queueAutomaticExplanation(shared.handle, GATE_CTX, next),
  ).toMatchObject({ ok: true, value: { disposition: "queued" } });
});

it("lets a reviewer join it while it waits and retry it once failed", async () => {
  const { requests, request, id } = await openQueued();
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { id, disposition: "joined" },
  });
  await shared.harness.raw("update explanation_attempt set state='failed'");
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { disposition: "queued" },
  });
  expect(await readAttempts()).toEqual([
    { origin: "automatic", reviewer_id: null, state: "failed" },
    {
      origin: "reviewer",
      reviewer_id: Number(GATE_REVIEWER),
      state: "waiting",
    },
  ]);
});

it("joins whatever order the inputs were assembled in", async () => {
  const { requests, request, input } = await openAutomatic();
  const inputs = Object.fromEntries(
    Object.entries(input.inputs).toReversed(),
  ) as typeof input.inputs;
  const queued = await queueAutomaticExplanation(shared.handle, GATE_CTX, {
    ...input,
    inputs,
  });
  expect(queued).toMatchObject({ ok: true });
  expect(await requests.request(request)).toMatchObject({
    ok: true,
    value: { disposition: "joined" },
  });
});

it("joins a reviewer's waiting request instead of queueing a second", async () => {
  const { requests, request, queue } = await openAutomatic();
  const first = await requests.request(request);
  if (!first.ok) {
    throw new Error(first.error);
  }
  expect(await queue()).toMatchObject({
    ok: true,
    value: { id: first.value.id, disposition: "joined" },
  });
  expect(await readAttempts()).toHaveLength(1);
});

it("never retries a reviewer's uncertain run on its own", async () => {
  const { requests, request, queue } = await openAutomatic();
  expect(await requests.request(request)).toMatchObject({ ok: true });
  await shared.harness.raw("update explanation_attempt set state='uncertain'");
  expect(await queue()).toMatchObject({
    ok: true,
    value: { disposition: "joined", state: "uncertain" },
  });
  expect(await readAttempts()).toHaveLength(1);
});

it("ignores an automatic origin smuggled into a reviewer request", async () => {
  const { requests, request } = await openAutomatic();
  const caller = { origin: ExplanationOrigins.AUTOMATIC };
  const forged = { ...request, ...caller, caller };
  await shared.harness.raw("delete from github_grant");
  expect(await requests.request(forged)).toEqual({
    ok: false,
    error: "denied",
  });
  expect(await readAttempts()).toEqual([]);
});

it("queues nothing once the daily cap is used", async () => {
  await setTestDailyCap(shared.handle, 1);
  const { queue, chargeBrief } = await openAutomatic();
  await chargeBrief();
  expect(await queue()).toEqual({ ok: false, error: "budget" });
  expect(await readAttempts()).toEqual([]);
});

it("names the cap when it is reached between queue and dispatch", async () => {
  await setTestDailyCap(shared.handle, 1);
  const { row, chargeBrief } = await openQueued();
  await chargeBrief();
  expect(await dispatchExplanation(shared.handle, row)).toEqual({
    ok: false,
    error: "budget",
  });
  expect(await countCharges()).toBe(1);
});

it("settles an attempt already sent after the mode is turned off", async () => {
  const { row } = await openQueued();
  const sent = await dispatchExplanation(shared.handle, row);
  if (!sent.ok) {
    throw new Error(sent.error);
  }
  await savePolicy({ ...automatic, mode: ExplanationModes.OFF });
  expect(await canReadExplanationJob(shared.handle, row)).toBe(true);
  const outcome = {
    state: ExplanationAttemptStates.FAILED,
    runId: sent.value,
    reason: "provider",
  } as const;
  expect(await finishExplanation(shared.handle, row, outcome)).toEqual({
    state: "failed",
    failure: "provider",
  });
});

it("refuses a row whose origin and reviewer disagree", async () => {
  await openQueued();
  await expect(
    shared.harness.raw("update explanation_attempt set origin='reviewer'"),
  ).rejects.toThrow("explanation_attempt_reviewer_check");
  await expect(
    shared.harness.raw("update explanation_attempt set reviewer_id=12"),
  ).rejects.toThrow("explanation_attempt_reviewer_check");
});

it("reads no attempt whose stored request fits the other origin", async () => {
  const { id } = await openQueued();
  await shared.harness.raw(
    "update explanation_attempt set origin='reviewer', reviewer_id=12",
  );
  expect(await readExplanationJob(shared.handle, id)).toBeUndefined();
});
