import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  EXPLANATION_SETTING_KEY,
  ExplanationModes,
} from "brief-core/explanation-policy";
import type { ExplanationAnswer, ExplanationPassage } from "types/explanation";
import { expect, it } from "vitest";
import {
  createExplanationHistory,
  readSpendBreakdown,
  utcDayBounds,
} from "../src";
import { internal } from "../src/db/handle";
import { queueAutomaticExplanation } from "../src/stores/explanation-automatic";
import { finishExplanation } from "../src/stores/explanation-completion";
import { readExplanationJob } from "../src/stores/explanation-request";
import type { ExplanationInputs } from "../src/stores/explanation-request/types";
import { readRequestSources } from "../src/testing";
import { seedExplanationRequest } from "./explanation-fixtures";
import {
  countQueuedJobs,
  GATE_CTX,
  GATE_REPO_ID,
  GATE_REVIEWER,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();
const route = {
  provider: "openai",
  model: "gpt-6.3-astra",
  effort: "medium",
} as const;
const OTHER_DIGEST = "9".repeat(64);
const NEXT_HEAD = "e".repeat(40);
const NEXT_MERGE_BASE = "d".repeat(40);
const OTHER_PR = 8;

function makePassage(
  side: ExplanationPassage["side"],
  ref: string,
): ExplanationPassage {
  return {
    kind: "code",
    path: "worker.ts",
    ref,
    side,
    hunk: 0,
    startId: 6,
    endId: 6,
    startLine: 2,
    endLine: 2,
    lines: ["queue();"],
  };
}

function makeAnswer(headSha: string, mergeBaseSha: string): ExplanationAnswer {
  const added = makePassage("new", headSha);
  const removed = makePassage("old", mergeBaseSha);
  return {
    headline: "The worker queues delivery.",
    summary: "",
    outcomes: [
      {
        id: "1",
        title: "Queue",
        explanation: "Delivery is saved first.",
        first: added,
        related: [removed],
        gaps: [],
      },
    ],
    smaller: [{ title: "Wait", text: "Retries start sooner.", passage: added }],
  };
}

type Seeded = Awaited<ReturnType<typeof seedExplanationRequest>>;

async function turnOnAutomatic({ inputs }: Seeded["request"]) {
  const db = internal(shared.handle);
  const repositories = [String(GATE_REPO_ID)];
  const mode = ExplanationModes.AUTOMATIC;
  const policy = { mode, allRepositories: false, repositories, route };
  await db.execute(
    sql`insert into instance_revision(id,revision) values (true,4) on conflict(id) do update set revision=4`,
  );
  await db.execute(
    sql`insert into connection(id,type,host,state,sealed_secret,key_ref,last_four) values (${inputs.connectionId},'openai','api.openai.com','active','dummy','local','test')`,
  );
  await db.execute(
    sql`insert into instance_setting(key,value,changed_at_revision) values (${EXPLANATION_SETTING_KEY},${JSON.stringify(policy)},4)`,
  );
}

interface PushOptions {
  readonly headSha?: string;
  readonly headIndex?: number;
  readonly prNumber?: number;
  readonly body?: string;
  readonly inputs?: Partial<ExplanationInputs>;
}

/** The brief a push stored, its pull request moved to that head, and what its explanation would ask. */
async function pushHead(seeded: Seeded, options: PushOptions = {}) {
  const { repo, pr, store, artifact, request } = seeded;
  const { headSha = NEXT_HEAD, body = artifact.body } = options;
  const { id: pullRequestId } = await repo.pullRequests.upsert({
    ...pr,
    prNumber: options.prNumber ?? pr.prNumber,
    liveRead: { readAt: new Date(), headSha },
  });
  const { id: briefId } = await store.briefs.write({
    ...artifact,
    pullRequestId,
    headSha,
    body,
    headIndex: options.headIndex ?? 2,
  });
  const inputs: ExplanationInputs = {
    ...request.inputs,
    headSha,
    mergeBaseSha: NEXT_MERGE_BASE,
    briefDigest: createHash("sha256").update(body).digest("hex"),
    sources: await readRequestSources(shared.handle, briefId),
    ...options.inputs,
  };
  return { pullRequestId, briefId, inputs, expiresAt: request.expiresAt };
}

type Pushed = Awaited<ReturnType<typeof pushHead>>;

function queue(pushed: Pushed) {
  return queueAutomaticExplanation(shared.handle, GATE_CTX, pushed);
}

async function dispatch(id: bigint) {
  const request = await readExplanationJob(shared.handle, id);
  if (!request) {
    throw new Error("No waiting attempt");
  }
  const runId = randomUUID();
  await shared.harness.raw(
    `update explanation_attempt set state='dispatching', dispatched_at=clock_timestamp(), run_id='${runId}' where id=${id}`,
  );
  return { request, runId };
}

async function complete(id: bigint) {
  const { request, runId } = await dispatch(id);
  const { headSha, mergeBaseSha } = request.inputs;
  const answer = makeAnswer(headSha, mergeBaseSha);
  const outcome = { state: "completed", runId, answer } as const;
  expect(
    await finishExplanation(shared.handle, request, outcome),
  ).toMatchObject({ state: "completed" });
}

async function queueFirst() {
  const seeded = await seedExplanationRequest(shared.handle, GATE_CTX);
  await turnOnAutomatic(seeded.request);
  const { pullRequestId, briefId, inputs, expiresAt } = seeded.request;
  const receipt = await queue({ pullRequestId, briefId, inputs, expiresAt });
  expect.assert(receipt.ok);
  return { seeded, firstId: receipt.value.id };
}

/** A brief whose automatic explanation was paid for and stored. */
async function openExplained() {
  const { seeded, firstId } = await queueFirst();
  await complete(firstId);
  return seeded;
}

function readResults(target: Pushed) {
  const history = createExplanationHistory(shared.handle, GATE_CTX);
  return history.results(target, async () => true);
}

const REUSED = {
  ok: true,
  value: { state: "completed", disposition: "reused" },
};
const PAID = { ok: true, value: { state: "waiting", disposition: "queued" } };

it("stores the earlier answer for a rebased brief under its own commits", async () => {
  const seeded = await openExplained();
  const jobs = await countQueuedJobs(shared);
  const pushed = await pushHead(seeded);

  expect(await queue(pushed)).toMatchObject(REUSED);

  expect(await countQueuedJobs(shared)).toBe(jobs);
  const [copied, ...others] = await readResults(pushed);
  expect(others).toEqual([]);
  expect(copied?.answer).toEqual(makeAnswer(NEXT_HEAD, NEXT_MERGE_BASE));
  expect(copied).toMatchObject({
    headSha: NEXT_HEAD,
    mergeBaseSha: NEXT_MERGE_BASE,
    briefDigest: pushed.inputs.briefDigest,
  });
});

it("leaves the earlier brief's own answer as it was", async () => {
  const seeded = await openExplained();
  const { pullRequestId, briefId, inputs, expiresAt } = seeded.request;
  const first = { pullRequestId, briefId, inputs, expiresAt };
  const before = await readResults(first);

  await queue(await pushHead(seeded));

  expect(await readResults(first)).toEqual(before);
});

it("counts no run and no tokens for a copied answer", async () => {
  const seeded = await openExplained();
  const day = utcDayBounds(new Date());
  const before = await readSpendBreakdown(shared.handle, day);

  const receipt = await queue(await pushHead(seeded));

  expect.assert(receipt.ok);
  expect(await readSpendBreakdown(shared.handle, day)).toEqual(before);
  const [attempt] = await shared.harness.raw(
    `select run_id,dispatched_at,input_tokens,output_tokens from explanation_attempt where id=${receipt.value.id}`,
  );
  expect(attempt).toEqual({
    run_id: null,
    dispatched_at: null,
    input_tokens: null,
    output_tokens: null,
  });
});

it("copies through a chain of rebases from one paid answer", async () => {
  const seeded = await openExplained();

  for (const headIndex of [2, 3, 4]) {
    const headSha = String(headIndex).repeat(40);
    const pushed = await pushHead(seeded, { headSha, headIndex });
    expect(await queue(pushed)).toMatchObject(REUSED);
    const [copied] = await readResults(pushed);
    expect(copied?.answer).toEqual(makeAnswer(headSha, NEXT_MERGE_BASE));
  }

  const [paid] = await shared.harness.raw(
    "select count(run_id)::int as calls from explanation_attempt",
  );
  expect(paid).toEqual({ calls: 1 });
});

it("copies once when two workers settle one brief together", async () => {
  const pushed = await pushHead(await openExplained());

  const receipts = await Promise.all([queue(pushed), queue(pushed)]);

  expect(receipts).toContainEqual({
    ok: true,
    value: expect.objectContaining(REUSED.value),
  });
  expect(receipts).toContainEqual({ ok: false, error: "duplicate" });
  expect(await readResults(pushed)).toHaveLength(1);
});

it.each<{ title: string; options: PushOptions }>([
  {
    title: "the diff, a group or a guide changed",
    options: { inputs: { packetDigest: OTHER_DIGEST } },
  },
  {
    title: "the prompt changed",
    options: { inputs: { promptDigest: OTHER_DIGEST } },
  },
  {
    title: "the reply filter changed",
    options: { inputs: { filterDigest: OTHER_DIGEST } },
  },
  {
    title: "a provider setting changed",
    options: { inputs: { configurationDigest: OTHER_DIGEST } },
  },
  {
    title: "a picture address in the description changed",
    options: {
      body: '{"pr":{"title":"Request","description":"Keep rows ![x](b.png)"}}',
    },
  },
  { title: "another pull request asked", options: { prNumber: OTHER_PR } },
])("pays when $title", async ({ options }) => {
  const seeded = await openExplained();

  expect(await queue(await pushHead(seeded, options))).toMatchObject(PAID);
});

it("pays when the model changed", async () => {
  const seeded = await openExplained();
  await shared.harness.raw(
    `update explanation_attempt set inputs = jsonb_set(inputs::jsonb, '{inputs,route,model}', '"gpt-6.2"')::text`,
  );

  expect(await queue(await pushHead(seeded))).toMatchObject(PAID);
});

it.each(["failed", "uncertain"] as const)(
  "pays when the earlier attempt ended %s",
  async (state) => {
    const { seeded, firstId } = await queueFirst();
    const { request, runId } = await dispatch(firstId);
    const outcome = { state, reason: "validation", runId } as const;
    await finishExplanation(shared.handle, request, outcome);

    expect(await queue(await pushHead(seeded))).toMatchObject(PAID);
  },
);

it("pays when the earlier attempt is still running", async () => {
  const { seeded, firstId } = await queueFirst();
  await dispatch(firstId);

  expect(await queue(await pushHead(seeded))).toMatchObject(PAID);
});

it("pays when the earlier answer was deleted", async () => {
  const seeded = await openExplained();
  await shared.harness.raw("delete from explanation_result");

  expect(await queue(await pushHead(seeded))).toMatchObject(PAID);
});

it("pays when the earlier brief was deleted", async () => {
  const seeded = await openExplained();
  const pushed = await pushHead(seeded);
  await shared.harness.raw(
    `delete from brief where id=${seeded.request.briefId}`,
  );

  expect(await queue(pushed)).toMatchObject(PAID);
});

it("pays when the earlier answer was asked for by hand", async () => {
  const seeded = await openExplained();
  await shared.harness.raw(
    `update explanation_attempt set origin='reviewer', reviewer_id=${GATE_REVIEWER}`,
  );

  expect(await queue(await pushHead(seeded))).toMatchObject(PAID);
});

it.each([
  { title: "an automatic answer", reviewerId: "null", origin: "automatic" },
  {
    title: "a reviewer's own answer",
    reviewerId: String(GATE_REVIEWER),
    origin: "reviewer",
  },
])(
  "pays when a reviewer asks on the new head after $title",
  async ({ origin, reviewerId }) => {
    const seeded = await openExplained();
    await shared.harness.raw(
      `update explanation_attempt set origin='${origin}', reviewer_id=${reviewerId}`,
    );
    const pushed = await pushHead(seeded);

    const asked = await seeded.requests.request({
      ...seeded.request,
      ...pushed,
    });

    expect(asked).toMatchObject(PAID);
  },
);

it("pays when a brief that has its answer is written again", async () => {
  const seeded = await openExplained();
  expect(await queue(await pushHead(seeded))).toMatchObject(REUSED);
  const rewritten = `${seeded.artifact.body} `;

  const pushed = await pushHead(seeded, { body: rewritten });

  expect(await queue(pushed)).toMatchObject(PAID);
});
