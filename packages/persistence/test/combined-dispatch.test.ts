import { sql } from "drizzle-orm";
import { internal } from "../src/db/handle";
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
} from "../src";
import { seedCombinedRequest } from "./combined-fixtures";
import {
  claimCombinedMeasurement,
  dispatchCombined,
} from "../src/stores/combined-dispatch";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { readCombinedMeter } from "../src/stores/combined-dispatch/meter";
import {
  waitMs,
  registerOwnPostgres,
  makeBriefTarget,
  GATE_CTX,
  GATE_REPO_ID,
  GATE_REVIEWER,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();
const target = {
  provider: "openai" as const,
  repoId: GATE_REPO_ID,
  prNumber: 7,
  reviewerId: GATE_REVIEWER,
};
const none = { runs: 0, tokens: 0, micros: 0 };

it("holds a reservation after project data is gone until UTC midnight", async () => {
  const runId = randomUUID();
  await shared.harness.raw(
    `insert into generation_attempt
    (generation_id,run_id,provider,combined_repo_id,combined_pr_number,combined_reviewer_id,combined_tokens,combined_micros)
    values (77,$1,'openai',$2,7,$3,1000,2900)`,
    [runId, String(GATE_REPO_ID), String(GATE_REVIEWER)],
  );
  const total = { runs: 1, tokens: 1000, micros: 2900 };
  const current = await readCombinedMeter(shared.handle, target);
  expect(current).toEqual({
    instance: total,
    provider: total,
    caller: total,
    pullRequest: total,
    repository: total,
  });
  const other = await readCombinedMeter(shared.handle, {
    ...target,
    prNumber: 8,
  });
  expect(other.pullRequest).toEqual(none);
  expect(other.repository).toEqual(total);
  const unrelated = await readCombinedMeter(shared.handle, {
    ...target,
    provider: "claude-code",
  });
  expect(unrelated.provider).toEqual(none);
  expect(unrelated.instance).toEqual(total);
  await shared.harness.raw(
    "update generation_attempt set started_at = started_at - interval '1 day'",
  );
  expect((await readCombinedMeter(shared.handle, target)).instance).toEqual(
    none,
  );
});

const limits = {
  inputTokens: 500,
  outputTokens: 500,
  totalTokens: 900,
  timeoutMs: 5000,
};
const transport = {
  provider: "openai",
  model: "gpt-6.3-astra",
  effort: "medium",
  limits,
  singleAttempt: true,
  inclusiveOutput: true,
  hardDeadline: true,
  subscription: false,
} as const;
const allowance = { runs: 1, tokens: 300, micros: 9 };
const policy = {
  display: true,
  initial: true,
  updates: false,
  limits,
  route: {
    provider: transport.provider,
    model: transport.model,
    effort: transport.effort,
  },
  answerTokens: 100,
  reasoningTokens: 100,
  tariff: { inputMicrosPerMillion: 30000, outputMicrosPerMillion: 30000 },
  allowUnpricedSubscription: false,
  daily: {
    instance: allowance,
    repository: allowance,
    caller: allowance,
    pullRequest: allowance,
    provider: allowance,
  },
  repositories: [{ repoId: String(GATE_REPO_ID) }],
};

async function prepareDispatch(
  handle: AppDatabase = shared.handle,
  bearer = false,
  useSharedBudget = false,
) {
  const db = internal(handle);
  const { request, requests } = await seedCombinedRequest(handle);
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
    sql`insert into instance_setting(key,value,changed_at_revision) values ('combined-policy',${JSON.stringify({ ...policy, useSharedBudget })},4)`,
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

it("charges the last permitted run once across concurrent deliveries", async () => {
  const { row } = await prepareDispatch();
  const id = await claimCombinedMeasurement(shared.handle, row);
  expect(id).toBeTypeOf("string");
  expect(
    await dispatchCombined(shared.handle, row, transport, randomUUID()),
  ).toBeUndefined();
  const send = () => dispatchCombined(shared.handle, row, transport, id);
  const results = await Promise.all([send(), send()]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await claimCombinedMeasurement(shared.handle, row)).toBeUndefined();
  expect((await readCombinedMeter(shared.handle, target)).instance).toEqual(
    allowance,
  );
  expect(
    await shared.harness.raw("select state,run_id from combined_attempt"),
  ).toEqual([{ state: "dispatching", run_id: results.find(Boolean) }]);
});

it.each([
  "update instance_revision set revision=5",
  "delete from auth_session",
  "delete from connection",
  "delete from generation",
  "update pull_request set github_head_sha='other'",
  "delete from combined_observation",
])("refuses dispatch without charging after %s", async (change) => {
  const { row } = await prepareDispatch();
  await shared.harness.raw(change);
  const stillEligible = change === "delete from generation";
  const id = await claimCombinedMeasurement(shared.handle, row);
  expect(Boolean(id)).toBe(stillEligible);
  expect(
    await dispatchCombined(shared.handle, row, transport, id),
  ).toBeUndefined();
  expect((await readCombinedMeter(shared.handle, target)).instance).toEqual(
    none,
  );
});

it("declines a different set of inputs under an existing request key", async () => {
  const { row } = await prepareDispatch();
  const changed = {
    ...row,
    inputs: { ...row.inputs, packetDigest: "9".repeat(64) },
  };
  expect(
    await dispatchCombined(shared.handle, changed, transport),
  ).toBeUndefined();
  expect((await readCombinedMeter(shared.handle, target)).instance).toEqual(
    none,
  );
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
      const { row } = await prepareDispatch(handle, false, true);
      const projection = createGenerationProjection(handle, GATE_CTX);
      const charge = projection.chargeRun({
        target: makeBriefTarget(row.pullRequestId, row.inputs.headSha),
        from: new Date("2000-01-01"),
        to: new Date("2100-01-01"),
        settingsRevision: 4n,
        runModel: transport,
      });
      const [ordinary, ...deliveries] = await Promise.all([
        charge,
        dispatchCombined(handle, row, transport),
        dispatchCombined(handle, row, transport),
      ]);
      if (!ordinary.ok) {
        throw new Error("Ordinary target missing");
      }
      const count =
        Number(ordinary.value.kind === "charged") +
        deliveries.filter(Boolean).length;
      expect(count).toBe(1);
      expect(await dispatchCombined(handle, row, transport)).toBeUndefined();
    } finally {
      await closeDb(handle);
    }
  },
);

it("refuses a revoked token even when its grant has an active session", async () => {
  const { row } = await prepareDispatch(shared.handle, true);
  await shared.harness.raw("update api_token set revoked_at=clock_timestamp()");
  expect(await dispatchCombined(shared.handle, row, transport)).toBeUndefined();
});

it("accepts the original active external-write token", async () => {
  const { row } = await prepareDispatch(shared.handle, true);
  await shared.harness.raw("delete from auth_session");
  expect(await dispatchCombined(shared.handle, row, transport)).toBeTypeOf(
    "string",
  );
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
        const { row } = await prepareDispatch(handle, bearer);
        let delivery: Promise<string | undefined> | undefined;
        await internal(handle).transaction(async (tx) => {
          const revoke = bearer
            ? sql`update api_token set revoked_at=clock_timestamp()`
            : sql`delete from auth_session`;
          await tx.execute(revoke);
          delivery = dispatchCombined(handle, row, transport);
          // Give the competing transaction time to reach the held credential.
          await waitMs(100);
          await tx.execute(
            sql`select id from github_grant where id=${row.grantId} for update nowait`,
          );
        });
        expect(await delivery).toBeUndefined();
        expect((await readCombinedMeter(handle, target)).instance).toEqual(
          none,
        );
      } finally {
        await closeDb(handle);
      }
    },
  );
}

checkRevocationRace(false);
checkRevocationRace(true);
