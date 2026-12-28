import { sql } from "drizzle-orm";
import { internal } from "../src/db/handle";
import {
  installGraphileStub,
  readRequestSources,
  readTestPostgresUrl,
} from "../src/testing";
import { createHash, randomUUID } from "node:crypto";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { PrStates } from "types/pull-requests";
import { expect, it } from "vitest";
import {
  ExplanationOrigins,
  createDb,
  closeDb,
  createArtifactStore,
  createExplanationHistory,
  createSessionAuth,
  createGrantAuth,
  createTenantRepository,
  type ScopeContext,
} from "../src";
import {
  finishExplanation,
  markExplanationValidating,
} from "../src/stores/explanation-completion";
import {
  createExplanationRequests,
  readExplanationJob,
} from "../src/stores/explanation-request";
import {
  registerOwnPostgres,
  countQueuedJobs,
  GATE_CTX,
  GATE_HEAD_SHA,
  GATE_REPO_ID,
  GATE_REVIEWER,
  makeGrant,
  makeFixtureReviewer,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();
async function allow() {
  return true;
}
const baseSha = "a".repeat(40);
const headSha = GATE_HEAD_SHA;
const future = new Date("2099-01-01");

async function queueAttempt(
  ctx: ScopeContext = GATE_CTX,
  handle = shared.handle,
) {
  const repo = createTenantRepository(handle, ctx);
  const pr = {
    repoId: GATE_REPO_ID,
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
    body: '{"pr":{"title":"Private source text","description":"Example"}}',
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
  const history = createExplanationHistory(handle, ctx);
  const sources = await readRequestSources(handle, briefId);
  const grant = await makeGrant(handle, GATE_REVIEWER, future);
  const credential = await createSessionAuth(handle).createSession({
    sessionTokenHash: "a".repeat(64),
    reviewerId: GATE_REVIEWER,
    grantId: grant.id,
    expiresAt: future,
  });
  const requests = createExplanationRequests(handle, ctx, {
    consumerAvailable: true,
  });
  const input = {
    ...target,
    reviewerId: GATE_REVIEWER,
    credential: { channel: "cookie", id: credential.id } as const,
    grantId: grant.id,
    expiresAt: future,
    inputs: {
      baseSha,
      headSha,
      mergeBaseSha: "b".repeat(40),
      briefDigest: createHash("sha256").update(artifact.body).digest("hex"),
      packetDigest: "1".repeat(64),
      configurationDigest: "2".repeat(64),
      promptDigest: "3".repeat(64),
      filterDigest: "4".repeat(64),
      settingsRevision: "4",
      route: {
        provider: "openai",
        model: "gpt-6.3-astra",
        effort: "medium",
      } as const,
      connectionId: randomUUID(),
      inputTokens: 100,
      maxOutputTokens: 200,
      timeoutMs: 5000,
      sources,
    },
  };
  const queued = await requests.request(input);
  if (!queued.ok) {
    throw new Error(queued.error);
  }
  const request = await readExplanationJob(handle, queued.value.id);
  if (!request) {
    throw new Error("Missing queued attempt");
  }
  return {
    input,
    request,
    requests,
    history,
    target,
    repo,
    pr,
    store,
    artifact,
  };
}

it("ends a waiting attempt once and leaves retries to a fresh request", async () => {
  const { input, request, requests } = await queueAttempt();
  const failure = { state: "failed", reason: "stale" } as const;
  expect(
    await finishExplanation(shared.handle, request, failure),
  ).toMatchObject({
    state: "failed",
  });
  expect(
    await finishExplanation(shared.handle, request, failure),
  ).toBeUndefined();
  expect(await readExplanationJob(shared.handle, request.id)).toBeUndefined();
  expect(await requests.read(request.id)).toMatchObject({ state: "failed" });
  expect(await countQueuedJobs(shared)).toBe(1);
  expect(await requests.request(input)).toMatchObject({
    ok: true,
    value: { disposition: "queued" },
  });
});

async function dispatchAttempt(ctx?: ScopeContext) {
  const queued = await queueAttempt(ctx);
  const runId = randomUUID();
  await shared.harness.raw(`update explanation_attempt set state='dispatching',
    dispatched_at=clock_timestamp(), run_id='${runId}'
    where id=${queued.request.id}`);
  return { ...queued, runId };
}

it("ends an uncertain dispatch for good and lets a reviewer ask again", async () => {
  const { input, request, runId, requests } = await dispatchAttempt();
  const outcome = { state: "uncertain", reason: "timeout", runId } as const;
  const waiting = { state: "failed", reason: "stale" } as const;
  expect(
    await finishExplanation(shared.handle, request, waiting),
  ).toBeUndefined();
  const other = { ...outcome, runId: randomUUID() };
  expect(
    await finishExplanation(shared.handle, request, other),
  ).toBeUndefined();
  expect(
    await finishExplanation(shared.handle, request, outcome),
  ).toMatchObject({
    state: "uncertain",
  });
  const failed = { ...waiting, runId };
  expect(
    await finishExplanation(shared.handle, request, failed),
  ).toBeUndefined();
  expect(await readExplanationJob(shared.handle, request.id)).toBeUndefined();
  expect(await requests.request(input)).toMatchObject({
    ok: true,
    value: { disposition: "queued", state: "waiting" },
  });
  expect(await countQueuedJobs(shared)).toBe(2);
  const costs = await shared.harness.raw(
    `select failure,input_tokens,output_tokens from explanation_attempt where id=${request.id}`,
  );
  expect(costs).toEqual([
    {
      failure: "timeout",
      input_tokens: null,
      output_tokens: null,
    },
  ]);
});

it("records inclusive usage on validation failure", async () => {
  const { request, runId, requests, history, target } = await dispatchAttempt();
  const { handle } = shared;
  expect(await markExplanationValidating(handle, request, randomUUID())).toBe(
    false,
  );
  expect(await markExplanationValidating(handle, request, runId)).toBe(true);
  expect(await markExplanationValidating(handle, request, runId)).toBe(false);
  expect(await requests.read(request.id)).toMatchObject({
    state: "validating",
  });
  const result = await finishExplanation(handle, request, {
    state: "failed",
    reason: "validation",
    runId,
    usage: { inputTokens: 73, outputTokens: 42, reasoningTokens: 15 },
  });
  expect(result).toMatchObject({ state: "failed" });
  expect(await history.results(target, allow)).toEqual([]);
  const costs = await shared.harness.raw(
    "select failure,input_tokens,output_tokens,completed_at is not null as finished from explanation_attempt",
  );
  expect(costs).toEqual([
    {
      failure: "validation",
      input_tokens: 73,
      output_tokens: 42,
      finished: true,
    },
  ]);
});

const queueCall = {
  label: "Queue call",
  kind: "code",
  path: "worker.ts",
  ref: headSha,
  side: "new",
  hunk: 0,
  startId: 6,
  endId: 6,
  startLine: 2,
  endLine: 2,
  lines: ["queue();"],
} as const;

const answer = {
  headline: "The worker queues delivery.",
  summary: "",
  type: "bug-fix",
  area: "Delivery: how reports reach their readers.",
  why: "Reports were lost when the mail server was down.",
  check: { text: "A report queued twice.", outcomeId: "1" },
  terms: [{ term: "Report", meaning: "The daily summary email." }],
  flow: {
    caption: "How a report is sent",
    paths: [
      {
        name: "In this PR",
        steps: [
          {
            label: "Save it",
            detail: "Before the first try",
            change: "added",
            branch: { when: "No space", steps: [{ label: "Tell the owner" }] },
          },
          { label: "Send it" },
        ],
      },
    ],
  },
  smaller: [
    {
      title: "Shorter wait",
      text: "Retries start sooner.",
      passage: queueCall,
    },
  ],
  omitted: 1,
  outcomes: [
    {
      id: "1",
      title: "Queue",
      explanation: "Delivery remains unknown.",
      how: "The worker saves the report before it sends it.",
      visual: {
        kind: "table",
        caption: "One delivery",
        columns: ["What is affected", "Queued", "Refused"],
        rows: [["Delivery", "Waiting", "Stopped"]],
      },
      first: queueCall,
      related: [],
      gaps: [],
    },
  ],
} as const;

it.each([
  { section: 1, state: "completed" },
  { section: 2, state: "failed" },
])("ends $state for a change in section $section of one", async (place) => {
  const { request, runId, history, target } = await dispatchAttempt({
    ownerUserId: GATE_REVIEWER,
  });
  const { section, state } = place;
  const outcomes = Array.from({ length: 5 }, (_, index) => ({
    ...answer.outcomes[0],
    id: String(index + 1),
    section,
  }));
  const split = {
    ...answer,
    sections: [{ title: "Lists", text: "Pages load sooner." }],
    outcomes,
    smaller: answer.smaller.map((change) => ({ ...change, section: 1 })),
    unexplained: ["A move"],
  };
  const success = { state: "completed", runId, answer: split } as const;
  expect(
    await finishExplanation(shared.handle, request, success),
  ).toMatchObject({ state });
  const saved = await history.results(target, allow);
  expect(saved.map((result) => result.answer)).toEqual(
    state === "completed" ? [split] : [],
  );
});

it("keeps a late answer with its original revision and sources", async () => {
  const { request, runId, history, target, repo, pr, store, artifact } =
    await dispatchAttempt({ ownerUserId: GATE_REVIEWER });
  const newHead = "f".repeat(40);
  await repo.pullRequests.upsert({
    ...pr,
    liveRead: { readAt: new Date(), headSha: newHead },
  });
  const newer = await store.briefs.write({
    ...artifact,
    headSha: newHead,
    headIndex: 2,
  });
  const success = { state: "completed", runId, answer } as const;
  expect(
    await finishExplanation(shared.handle, request, success),
  ).toMatchObject({
    state: "completed",
  });
  const duplicate = {
    ...success,
    answer: { ...answer, headline: "Overwritten" },
  };
  expect(
    await finishExplanation(shared.handle, request, duplicate),
  ).toBeUndefined();
  const results = await history.results(target, allow);
  const sources = request.inputs.sources.map((source) => ({
    ...source,
    observedAt: expect.any(String),
  }));
  expect(results).toMatchObject([
    {
      headSha,
      baseSha,
      headIndex: 1,
      answer,
      sources,
      provider: "openai",
      model: "gpt-6.3-astra",
      effort: "medium",
      mergeBaseSha: request.inputs.mergeBaseSha,
      briefDigest: request.inputs.briefDigest,
      packetDigest: request.inputs.packetDigest,
      promptDigest: request.inputs.promptDigest,
      configurationDigest: request.inputs.configurationDigest,
      filterDigest: request.inputs.filterDigest,
    },
  ]);
  const serialized = JSON.stringify(results);
  expect(serialized).not.toContain("Private source text");
  expect(serialized).not.toContain(request.inputs.connectionId);
  expect(serialized).not.toContain("grantId");
  expect(
    await history.results({ ...target, briefId: newer.id }, allow),
  ).toEqual([]);
  expect(await history.results(target, async () => false)).toEqual([]);
});

it.each([
  "ended session",
  "revoked grant",
  "expired grant",
  "erased source",
  "recaptured source",
  "rewritten Brief",
  "unreachable PR",
])("withholds the answer and records failure for %s", async (change) => {
  const { input, request, requests, history, target, runId, store, artifact } =
    await dispatchAttempt();
  switch (change) {
    case "ended session":
      await shared.harness.raw("delete from auth_session");
      break;
    case "revoked grant":
      await createGrantAuth(shared.handle).retireGrant(
        input.grantId,
        new Date(),
      );
      break;
    case "expired grant":
      await shared.harness.raw(
        "update github_grant set refresh_expires_at = '2020-01-01'",
      );
      break;
    case "erased source":
      await shared.harness.raw("delete from explanation_observation");
      break;
    case "recaptured source":
      await shared.harness.raw("delete from explanation_observation");
      await store.briefs.write(artifact);
      break;
    case "rewritten Brief":
      await store.briefs.write({
        ...artifact,
        body: '{"pr":{"title":"Edited","description":""}}',
      });
      break;
    case "unreachable PR":
      await shared.harness.raw(
        "update pull_request set github_unreachable_at=now()",
      );
      break;
  }
  const success = { state: "completed", runId, answer } as const;
  expect(
    await finishExplanation(shared.handle, request, success),
  ).toMatchObject({
    state: "failed",
  });
  expect(await requests.read(request.id)).toMatchObject({ state: "failed" });
  expect(await history.results(target, allow)).toEqual([]);
  expect(await readExplanationJob(shared.handle, request.id)).toBeUndefined();
});

it("stores an automatic answer with no session or grant behind it", async () => {
  const { request, requests, history, target, runId } = await dispatchAttempt();
  await shared.harness.raw(
    `update explanation_attempt set origin='automatic', reviewer_id=null,
      inputs=(inputs::jsonb - 'grantId' - 'credential')::text`,
  );
  await shared.harness.raw("delete from auth_session");
  await shared.harness.raw("delete from github_grant");
  const success = { state: "completed", runId, answer } as const;
  expect(
    await finishExplanation(shared.handle, request, success),
  ).toBeUndefined();

  const automatic = await requests.read(request.id);
  if (!automatic) {
    throw new Error("Missing automatic attempt");
  }
  expect(automatic.caller).toEqual({ origin: "automatic" });
  expect(await finishExplanation(shared.handle, automatic, success)).toEqual({
    state: "completed",
  });
  expect(await history.results(target, allow)).toHaveLength(1);
});

it("rejects a different owner, attempt, request key, grant or inputs", async () => {
  const { input, request, runId, history, target } = await dispatchAttempt({
    ownerUserId: GATE_REVIEWER,
  });
  const newGrant = await makeGrant(shared.handle, GATE_REVIEWER, future);
  const success = { state: "completed", runId, answer } as const;
  const { reviewerId, grantId, credential } = input;
  const origin = ExplanationOrigins.REVIEWER;
  const caller = { origin, reviewerId, grantId, credential };
  expect(request.caller).toEqual(caller);
  const attempts = [
    { ...request, ctx: { ownerUserId: makeFixtureReviewer() } },
    { ...request, id: request.id + 1n },
    { ...request, requestKey: "0".repeat(64) },
    {
      ...request,
      caller: {
        ...caller,
        credential: { ...input.credential, id: input.credential.id + 1n },
      },
    },
    { ...request, caller: { ...caller, grantId: newGrant.id } },
    { ...request, caller: { origin: ExplanationOrigins.AUTOMATIC } },
    { ...request, inputs: { ...request.inputs, packetDigest: "0".repeat(64) } },
  ];
  for (const other of attempts) {
    expect(await markExplanationValidating(shared.handle, other, runId)).toBe(
      false,
    );
    expect(
      await finishExplanation(shared.handle, other, success),
    ).toBeUndefined();
  }
  expect(await history.results(target, allow)).toEqual([]);
  expect(await markExplanationValidating(shared.handle, request, runId)).toBe(
    true,
  );
  expect(
    await finishExplanation(shared.handle, request, success),
  ).toMatchObject({
    state: "completed",
  });
});

it("never persists arbitrary failure text from a provider", async () => {
  const { request, runId } = await dispatchAttempt();
  const reason = "private provider message" as "provider";
  expect(
    await finishExplanation(shared.handle, request, {
      state: "failed",
      reason,
      runId,
    }),
  ).toEqual({ state: "failed", failure: "unavailable" });
  expect(
    await shared.harness.raw("select failure from explanation_attempt"),
  ).toEqual([{ failure: "unavailable" }]);
});

it("keeps the exact refusal on the row and tells callers a broader one", async () => {
  const { request, runId, requests } = await dispatchAttempt();
  const finished = await finishExplanation(shared.handle, request, {
    state: "failed",
    reason: "no-headline",
    runId,
  });
  expect(finished).toEqual({ state: "failed", failure: "no-headline" });
  expect(
    await shared.harness.raw("select failure from explanation_attempt"),
  ).toEqual([{ failure: "no-headline" }]);
  expect(await requests.read(request.id)).toMatchObject({
    state: "failed",
    reason: "validation",
  });
});

const [savedPosition] = answer.outcomes;
const [smallerChange] = answer.smaller;
const strayCall = { ...queueCall, ref: "d".repeat(40) };
it.each([
  [
    "an extra private field",
    "unstorable-answer",
    { ...answer, privateNote: "Do not persist" },
  ],
  [
    "a passage from another revision",
    "wrong-revision",
    { ...answer, outcomes: [{ ...savedPosition, first: strayCall }] },
  ],
  [
    "a smaller change from another revision",
    "wrong-revision",
    { ...answer, smaller: [{ ...smallerChange, passage: strayCall }] },
  ],
])("rejects an answer containing %s", async (_defect, failure, invalid) => {
  const { request, runId, history, target, requests } = await dispatchAttempt();
  const success = { state: "completed", runId, answer: invalid } as const;
  expect(await finishExplanation(shared.handle, request, success)).toEqual({
    state: "failed",
    failure,
  });
  expect(await history.results(target, allow)).toEqual([]);
  expect(await requests.read(request.id)).toMatchObject({
    state: "failed",
    reason: "validation",
  });
});

it("rolls back completion on a result conflict without exposing evidence", async () => {
  const { request, runId, requests } = await dispatchAttempt();
  await shared.harness
    .raw(`insert into explanation_result(installation_id,pull_request_id,brief_id,attempt_id,body_version,body)
    select installation_id,pull_request_id,brief_id,id,1,'{}' from explanation_attempt`);
  const success = { state: "completed", runId, answer } as const;
  const completion = finishExplanation(shared.handle, request, success);
  await expect(completion).rejects.toThrow("Explanation result write failed");
  expect(await requests.read(request.id)).toMatchObject({
    state: "dispatching",
  });
});

it("refuses a missing or malformed run and any move back to waiting", async () => {
  const { request, runId, requests } = await dispatchAttempt();
  const invalid = [
    { state: "completed", answer },
    { state: "uncertain", runId: "invalid" },
    { state: "waiting", runId },
  ];
  for (const outcome of invalid) {
    const input = outcome as Parameters<typeof finishExplanation>[2];
    expect(
      await finishExplanation(shared.handle, request, input),
    ).toBeUndefined();
  }
  expect(await requests.read(request.id)).toMatchObject({
    state: "dispatching",
  });
});

it("keeps an uncertain dispatch when usage is unrepresentable", async () => {
  const { request, runId } = await dispatchAttempt();
  const outcome = {
    state: "uncertain",
    runId,
    usage: { inputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 1 },
  } as const;
  expect(
    await finishExplanation(shared.handle, request, outcome),
  ).toMatchObject({
    state: "uncertain",
  });
  const costs = await shared.harness.raw(
    "select input_tokens,output_tokens from explanation_attempt",
  );
  expect(costs).toEqual([
    {
      input_tokens: null,
      output_tokens: null,
    },
  ]);
});

const serverUrl = readTestPostgresUrl(process.env);
const own = registerOwnPostgres(serverUrl);
it.skipIf(!serverUrl)(
  "rejects an identical observation reinserted by a transaction that began before queueing",
  async () => {
    const handle = createDb(own.url);
    try {
      await installGraphileStub(handle);
      const db = internal(handle);
      const request = await db.transaction(async (tx) => {
        await tx.execute(sql`select now()`);
        const queued = await queueAttempt(GATE_CTX, handle);
        await tx.execute(
          sql`create temporary table captured on commit drop as select * from explanation_observation`,
        );
        await tx.execute(sql`delete from explanation_observation`);
        await tx.execute(
          sql`insert into explanation_observation (installation_id,pull_request_id,brief_id,source_key,source_version,body) select installation_id,pull_request_id,brief_id,source_key,source_version,body from captured`,
        );
        return queued.request;
      });
      const runId = randomUUID();
      await db.execute(
        sql`update explanation_attempt set state='dispatching',run_id=${runId},dispatched_at=clock_timestamp() where id=${request.id}`,
      );
      const result = await finishExplanation(handle, request, {
        state: "completed",
        runId,
        answer,
      });
      expect(result).toMatchObject({ state: "failed" });
    } finally {
      await closeDb(handle);
    }
  },
);
