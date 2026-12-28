import { SPLIT_EXPLANATION_TIMEOUT_MS } from "brief-core/explanation-policy";
import { sql } from "drizzle-orm";
import { internal } from "../src/db/handle";
import { generationAttempt } from "../src/schema/generation-attempt";
import {
  installGraphileStub,
  readTestPostgresUrl,
  setTestDailyCap,
} from "../src/testing";
import {
  type AppDatabase,
  createDb,
  closeDb,
  createSessionAuth,
  createGenerationProjection,
  createIngestRoutines,
  readSpendBreakdown,
  type ExplanationInputs,
} from "../src";
import { seedExplanationRequest } from "./explanation-fixtures";
import {
  canMeasureExplanation,
  claimExplanationMeasurement,
  dispatchExplanation,
} from "../src/stores/explanation-dispatch";
import { PrStates } from "types/pull-requests";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  waitMs,
  registerOwnPostgres,
  makeBriefTarget,
  GATE_CTX,
  GATE_REPO_ID,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();
const route = {
  provider: "openai",
  model: "gpt-6.3-astra",
  effort: "medium",
} as const;
const policy = {
  mode: "on-demand",
  allRepositories: false,
  repositories: [String(GATE_REPO_ID)],
  route,
};

const REFUSED = { ok: false, error: "refused" };

async function countCharges(handle: AppDatabase = shared.handle) {
  return internal(handle).$count(generationAttempt);
}

function replacePolicy(next: object) {
  return `update instance_setting set value='${JSON.stringify(next)}'`;
}

async function prepareDispatch(
  handle: AppDatabase = shared.handle,
  bearer = false,
  split: Partial<ExplanationInputs> = {},
) {
  const db = internal(handle);
  const { request: seeded, requests } = await seedExplanationRequest(handle);
  const request = { ...seeded, inputs: { ...seeded.inputs, ...split } };
  const { inputs, grantId, reviewerId, pullRequestId } = request;
  const session = await createSessionAuth(handle).createSession({
    sessionTokenHash: "a".repeat(64),
    reviewerId,
    reviewerLogin: "reviewer",
    grantId,
    expiresAt: request.expiresAt,
  });
  const projection = createGenerationProjection(handle, GATE_CTX);
  await projection.upsertPending(
    makeBriefTarget(pullRequestId, inputs.headSha),
  );
  await db.execute(
    sql`insert into instance_revision(id,revision) values (true,4) on conflict(id) do update set revision=4`,
  );
  await db.execute(
    sql`insert into instance_setting(key,value,changed_at_revision) values ('explanation-policy',${JSON.stringify(policy)},4)`,
  );
  await db.execute(
    sql`insert into connection(id,type,host,state,sealed_secret,key_ref,last_four) values (${inputs.connectionId},'openai','api.openai.com','active','dummy','local','test')`,
  );
  const credential = bearer
    ? ({ channel: "bearer", id: 1n } as const)
    : ({ channel: "cookie", id: session.id } as const);
  if (bearer) {
    await db.execute(
      sql`insert into api_token(id,token_hash,user_id,name,scope,grant_id) overriding system value values(1,'stub',${reviewerId},'test','external-write',${grantId})`,
    );
  }
  const [receipt, joined] = await Promise.all([
    requests.request({ ...request, credential }),
    requests.request({ ...request, credential }),
  ]);
  if (!joined.ok) {
    throw new Error(joined.error);
  }
  if (!receipt.ok) {
    throw new Error(receipt.error);
  }
  expect(receipt.value.id).toBe(joined.value.id);
  const row = await requests.read(receipt.value.id);
  if (!row) {
    throw new Error("No waiting attempt");
  }
  return { row, requests, request };
}

it("rejects a merged request with only the generated head available", async () => {
  const { row, requests, request } = await prepareDispatch();
  const claim = await claimExplanationMeasurement(shared.handle, row);
  expect.assert(claim);
  await shared.harness.raw(
    "update pull_request set state='merged', closed_at=now(), github_head_sha=null",
  );
  expect(await canMeasureExplanation(shared.handle, row, claim, true)).toBe(
    false,
  );
  const sent = await dispatchExplanation(
    shared.handle,
    row,
    claim,
    undefined,
    true,
  );
  expect(sent).toEqual(REFUSED);
  expect(await countCharges()).toBe(0);
  expect(await requests.request(request)).toEqual({
    ok: false,
    error: "stale",
  });
});

it("never substitutes the generated head after a conflicting merge", async () => {
  const { row, requests, request } = await prepareDispatch();
  const claim = await claimExplanationMeasurement(shared.handle, row);
  expect.assert(claim);
  const ingest = createIngestRoutines(shared.handle, GATE_CTX);
  const merged = await ingest.recordState({
    repoId: row.repoId,
    prNumber: row.prNumber,
    baseSha: row.inputs.baseSha,
    state: PrStates.MERGED,
    closedAt: new Date(),
    mergedHeadSha: "d".repeat(40),
  });
  expect(merged.pullRequest.githubHeadSha).toBe("d".repeat(40));
  expect(await canMeasureExplanation(shared.handle, row, claim)).toBe(false);
  expect(await dispatchExplanation(shared.handle, row, claim)).toEqual(REFUSED);
  expect(await countCharges()).toBe(0);
  expect(await requests.request(request)).toEqual({
    ok: false,
    error: "stale",
  });
});

it("permits only the current measurement until dispatch", async () => {
  const { row } = await prepareDispatch();
  const id = await claimExplanationMeasurement(shared.handle, row);
  expect.assert(id);
  const allowed = (claim: string) =>
    canMeasureExplanation(shared.handle, row, claim);
  expect(await allowed(randomUUID())).toBe(false);
  expect(await allowed(id)).toBe(true);
  expect(await allowed(id)).toBe(true);
  expect(await countCharges()).toBe(0);
  const sent = await dispatchExplanation(shared.handle, row, id);
  expect(sent.ok).toBe(true);
  expect(await allowed(id)).toBe(false);
  expect(await countCharges()).toBe(1);
});

it("charges the last permitted run once across concurrent deliveries", async () => {
  await setTestDailyCap(shared.handle, 1);
  const { row } = await prepareDispatch();
  const id = await claimExplanationMeasurement(shared.handle, row);
  expect(id).toBeTypeOf("string");
  expect(await dispatchExplanation(shared.handle, row, randomUUID())).toEqual(
    REFUSED,
  );
  const send = () => dispatchExplanation(shared.handle, row, id);
  const results = await Promise.all([send(), send()]);
  const [sent, ...others] = results.filter((result) => result.ok);
  expect(others).toEqual([]);
  expect(await claimExplanationMeasurement(shared.handle, row)).toBeUndefined();
  expect(await countCharges()).toBe(1);
  expect(
    await shared.harness.raw("select state,run_id from explanation_attempt"),
  ).toEqual([{ state: "dispatching", run_id: sent?.value }]);
});

it("counts a second call as spend, not as a brief in parts", async () => {
  const { row } = await prepareDispatch();
  const sent = await dispatchExplanation(shared.handle, row);
  if (!sent.ok) {
    throw new Error(sent.error);
  }
  const day = { from: new Date("2000-01-01"), to: new Date("2100-01-01") };
  const projection = createGenerationProjection(shared.handle, GATE_CTX);
  await projection.claimUnits({ ...day, runId: sent.value, units: 1 });
  expect(await readSpendBreakdown(shared.handle, day)).toEqual({
    startedUnits: 2,
    largeRuns: { runs: 0, units: 0 },
  });
});

const SPLIT = {
  parts: 3,
  /** The limit of three parts, at the two bytes a token an API request is stored in. */
  inputTokens: 2_400_000,
  timeoutMs: SPLIT_EXPLANATION_TIMEOUT_MS,
};

it("charges every run of an explanation in parts at once", async () => {
  await setTestDailyCap(shared.handle, 4);
  const { row } = await prepareDispatch(shared.handle, false, SPLIT);
  expect(row.inputs.parts).toBe(3);
  expect(await dispatchExplanation(shared.handle, row)).toMatchObject({
    ok: true,
  });
  const day = { from: new Date("2000-01-01"), to: new Date("2100-01-01") };
  expect(await readSpendBreakdown(shared.handle, day)).toEqual({
    startedUnits: 4,
    largeRuns: { runs: 0, units: 0 },
  });
});

it("starts no part when the cap cannot fit them all", async () => {
  await setTestDailyCap(shared.handle, 3);
  const { row } = await prepareDispatch(shared.handle, false, SPLIT);
  expect(await dispatchExplanation(shared.handle, row)).toEqual({
    ok: false,
    error: "budget",
  });
  expect(await countCharges()).toBe(0);
});

it("refuses parts that hold more than their limit together", async () => {
  const inputs = { ...SPLIT, inputTokens: SPLIT.inputTokens + 1 };
  const { row } = await prepareDispatch(shared.handle, false, inputs);
  expect(await dispatchExplanation(shared.handle, row)).toEqual(REFUSED);
  expect(await countCharges()).toBe(0);
});

it.each([
  "update instance_revision set revision=5",
  "delete from auth_session",
  "delete from connection",
  "delete from generation",
  "update pull_request set github_head_sha='other'",
  "delete from explanation_observation",
])("refuses dispatch without charging after %s", async (change) => {
  const { row } = await prepareDispatch();
  await shared.harness.raw(change);
  const stillEligible = change === "delete from generation";
  const id = await claimExplanationMeasurement(shared.handle, row);
  expect(Boolean(id)).toBe(stillEligible);
  expect(await dispatchExplanation(shared.handle, row, id)).toEqual(REFUSED);
  expect(await countCharges()).toBe(0);
});

it.each([
  ["the mode is off", { ...policy, mode: "off" }],
  ["the repository left the list", { ...policy, repositories: ["999"] }],
  ["the route changed", { ...policy, route: { ...route, effort: "high" } }],
  [
    "the brief generator is unreadable",
    { mode: "on-demand", allRepositories: true, repositories: [] },
  ],
])("refuses dispatch without charging once %s", async (_name, next) => {
  const { row } = await prepareDispatch();
  // The revision stays put, so only the locked policy itself can refuse.
  await shared.harness.raw(replacePolicy(next));
  expect(await claimExplanationMeasurement(shared.handle, row)).toBeUndefined();
  expect(await dispatchExplanation(shared.handle, row)).toEqual(REFUSED);
  expect(await countCharges()).toBe(0);
});

it("sends nothing once the shared daily cap is used", async () => {
  await setTestDailyCap(shared.handle, 1);
  const { row } = await prepareDispatch();
  const projection = createGenerationProjection(shared.handle, GATE_CTX);
  await projection.chargeRun({
    target: makeBriefTarget(row.pullRequestId, row.inputs.headSha),
    from: new Date("2000-01-01"),
    to: new Date("2100-01-01"),
    settingsRevision: 4n,
    runModel: route,
  });
  expect(await countCharges()).toBe(1);
  expect(await dispatchExplanation(shared.handle, row)).toEqual({
    ok: false,
    error: "budget",
  });
  expect(await countCharges()).toBe(1);
});

it("declines a different set of inputs under an existing request key", async () => {
  const { row } = await prepareDispatch();
  const changed = {
    ...row,
    inputs: { ...row.inputs, packetDigest: "9".repeat(64) },
  };
  expect(await dispatchExplanation(shared.handle, changed)).toEqual(REFUSED);
  expect(await countCharges()).toBe(0);
});

const url = readTestPostgresUrl(process.env);
const own = registerOwnPostgres(url);
it.skipIf(!url)(
  "shares the final Started run with ordinary generation on Postgres",
  async () => {
    const handle = createDb(own.url);
    try {
      await installGraphileStub(handle);
      await setTestDailyCap(handle, 1);
      const { row } = await prepareDispatch(handle);
      const projection = createGenerationProjection(handle, GATE_CTX);
      const charge = projection.chargeRun({
        target: makeBriefTarget(row.pullRequestId, row.inputs.headSha),
        from: new Date("2000-01-01"),
        to: new Date("2100-01-01"),
        settingsRevision: 4n,
        runModel: route,
      });
      const [ordinary, ...deliveries] = await Promise.all([
        charge,
        dispatchExplanation(handle, row),
        dispatchExplanation(handle, row),
      ]);
      if (!ordinary.ok) {
        throw new Error("Ordinary target missing");
      }
      const count =
        Number(ordinary.value.kind === "charged") +
        deliveries.filter(({ ok }) => ok).length;
      expect(count).toBe(1);
      expect(await dispatchExplanation(handle, row)).toMatchObject({
        ok: false,
      });
    } finally {
      await closeDb(handle);
    }
  },
);

it("refuses a revoked token even when its grant has an active session", async () => {
  const { row } = await prepareDispatch(shared.handle, true);
  await shared.harness.raw("update api_token set revoked_at=clock_timestamp()");
  expect(await dispatchExplanation(shared.handle, row)).toEqual(REFUSED);
});

it("accepts the original active external-write token", async () => {
  const { row } = await prepareDispatch(shared.handle, true);
  await shared.harness.raw("delete from auth_session");
  expect(await dispatchExplanation(shared.handle, row)).toMatchObject({
    ok: true,
  });
});

function checkRevocationRace(bearer: boolean) {
  const isolated = registerOwnPostgres(url);
  const channel = bearer ? "token revocation" : "logout";
  it.skipIf(!url)(
    `does not lock a grant ahead of ${channel} on Postgres`,
    async () => {
      const handle = createDb(isolated.url);
      try {
        await installGraphileStub(handle);
        const { row, request } = await prepareDispatch(handle, bearer);
        let delivery: ReturnType<typeof dispatchExplanation> | undefined;
        await internal(handle).transaction(async (tx) => {
          const revoke = bearer
            ? sql`update api_token set revoked_at=clock_timestamp()`
            : sql`delete from auth_session`;
          await tx.execute(revoke);
          delivery = dispatchExplanation(handle, row);
          // Give the competing transaction time to reach the held credential.
          await waitMs(100);
          await tx.execute(
            sql`select id from github_grant where id=${request.grantId} for update nowait`,
          );
        });
        expect(await delivery).toEqual(REFUSED);
        expect(await countCharges(handle)).toBe(0);
      } finally {
        await closeDb(handle);
      }
    },
  );
}

checkRevocationRace(false);
checkRevocationRace(true);

it.each([
  { bytes: 800_000, charges: 1 },
  { bytes: 800_001, charges: 0 },
])(
  "holds an API request of $bytes bytes to the token limit",
  async ({ bytes, charges }) => {
    const { row } = await prepareDispatch(shared.handle, false, {
      inputTokens: bytes,
    });
    await dispatchExplanation(shared.handle, row);
    expect(await countCharges()).toBe(charges);
  },
);

it("refuses a reservation when time runs out under the cap lock", async () => {
  const { row } = await prepareDispatch();
  const id = await claimExplanationMeasurement(shared.handle, row);
  expect.assert(id);
  const sent = await dispatchExplanation(shared.handle, row, id, () => false);
  expect(sent).toEqual(REFUSED);
  expect(await countCharges()).toBe(0);
});
