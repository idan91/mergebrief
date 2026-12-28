import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { explanationPolicySchema } from "brief-core/explanation-policy";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { PrStates } from "types/pull-requests";
import { expect, it, onTestFinished } from "vitest";
import { createExplanationHistory, createTenantRepository } from "../src";
import { fromDrizzle } from "../src/db/handle";
import { createExplanationRequests } from "../src/stores/explanation-request";
import {
  GATE_CTX,
  GATE_REPO_ID,
  GATE_REVIEWER,
  MIGRATION_REPLAY_TIMEOUT_MS,
} from "./helpers";
import { MIGRATIONS, migrateThrough } from "./migrate-through";
import { insertOldBrief } from "./old-brief";

const LAST_OLD_SHAPE = "0018_combined_answer_visual";
const BEFORE_VISUALS = "0017_combined_reservation";
const WITH_TONES = "0025_brief_opens_at";
const WITH_STATES = "0027_drop_stored_discussion";
const OLD_POLICY_KEY = "combined-policy";
const POLICY_KEY = "explanation-policy";
const ROUTE = { provider: "openai", model: "gpt-6.3-astra", effort: "medium" };
const REPO = "11";
const OTHER_REPO = "12";

const CAP = { runs: 10, tokens: 1_000_000, micros: 1_000_000 };
const DAILY = {
  instance: CAP,
  repository: CAP,
  caller: CAP,
  pullRequest: CAP,
  provider: CAP,
};

const OLD_POLICY = {
  display: true,
  initial: true,
  updates: true,
  limits: {
    inputTokens: 128_000,
    outputTokens: 16_000,
    totalTokens: 144_000,
    timeoutMs: 300_000,
  },
  route: ROUTE,
  answerTokens: 8000,
  reasoningTokens: 8000,
  tariff: {
    inputMicrosPerMillion: 1_000_000,
    outputMicrosPerMillion: 8_000_000,
  },
  allowUnpricedSubscription: false,
  daily: DAILY,
  repositories: [{ repoId: REPO }, { repoId: OTHER_REPO }],
};

async function openOldDatabase(tag: string) {
  const client = await PGlite.create();
  onTestFinished(() => client.close());
  const db = drizzle(client);
  await migrateThrough(db, tag);
  return { client, db };
}

const NEXT_POLICY = {
  mode: "off",
  allRepositories: false,
  repositories: [REPO, OTHER_REPO],
  route: ROUTE,
};

const { route: _nextRoute, ...NEXT_ON_GENERATOR } = NEXT_POLICY;
const RESTRICTIONS = [
  { display: false },
  { initial: false },
  { updates: false },
  { daily: { runs: 1 } },
  { limits: { inputTokens: 1000 } },
];

interface PolicyCase {
  name: string;
  old: object;
  next: object;
}

const POLICY_CASES: PolicyCase[] = [
  { name: "listed repositories", old: OLD_POLICY, next: NEXT_POLICY },
  {
    name: "no listed repository",
    old: { ...OLD_POLICY, repositories: [] },
    next: { ...NEXT_POLICY, repositories: [] },
  },
  {
    name: "every repository",
    old: {
      ...OLD_POLICY,
      allRepositories: true,
      repositories: [{ repoId: REPO, display: true }],
    },
    next: { ...NEXT_POLICY, allRepositories: true, repositories: [REPO] },
  },
  {
    name: "the brief generator's model",
    old: { ...OLD_POLICY, useGenerator: true },
    next: NEXT_ON_GENERATOR,
  },
  {
    name: "a model of its own",
    old: { ...OLD_POLICY, useGenerator: false },
    next: NEXT_POLICY,
  },
  ...RESTRICTIONS.map((restriction) => ({
    name: `every repository except ${JSON.stringify(restriction)}`,
    old: {
      ...OLD_POLICY,
      allRepositories: true,
      repositories: [{ repoId: REPO, ...restriction }, { repoId: OTHER_REPO }],
    },
    next: { ...NEXT_POLICY, repositories: [OTHER_REPO] },
  })),
];

async function storePolicy(client: PGlite, policy: object) {
  await client.query(
    `insert into instance_setting (key, value, changed_at_revision)
     values ($1, $2, 4)
     on conflict (key) do update set value = excluded.value`,
    [OLD_POLICY_KEY, JSON.stringify(policy)],
  );
}

async function readStoredPolicy(client: PGlite, key: string): Promise<unknown> {
  const { rows } = await client.query<{ value: string }>(
    "select value from instance_setting where key = $1",
    [key],
  );
  return JSON.parse(rows[0]?.value ?? "null");
}

it(
  "turns a stored policy off and keeps its repositories and model",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { client, db } = await openOldDatabase(LAST_OLD_SHAPE);
    await migrate(db, { migrationsFolder: MIGRATIONS });
    // The setting is one row, so each case replays its own statement.
    const file = join(MIGRATIONS, "0020_combined_modes.sql");
    const [statement] = (await readFile(file, "utf8")).split(
      "--> statement-breakpoint",
    );
    expect.assert(statement);

    for (const { name, old, next } of POLICY_CASES) {
      await storePolicy(client, old);

      await client.query(statement);
      const stored = await readStoredPolicy(client, OLD_POLICY_KEY);
      const valid = explanationPolicySchema.safeParse(stored).success;
      expect.soft({ name, stored, valid }).toEqual({
        name,
        stored: next,
        valid: true,
      });

      await client.query(statement);
      const replayed = await readStoredPolicy(client, OLD_POLICY_KEY);
      expect.soft({ name, replayed }).toEqual({ name, replayed: next });
    }
  },
);

const REVISION = { baseSha: "a".repeat(40), headSha: "b".repeat(40) };
const DIGEST = "1".repeat(64);
const OTHER_ROUTE = { ...ROUTE, effort: "high" };
const DIGESTS = {
  mergeBaseSha: REVISION.baseSha,
  briefDigest: DIGEST,
  packetDigest: DIGEST,
  configurationDigest: DIGEST,
  promptDigest: DIGEST,
  filterDigest: DIGEST,
};
const ROUTED_INPUTS = {
  ...REVISION,
  ...DIGESTS,
  settingsRevision: "4",
  route: OTHER_ROUTE,
  connectionId: randomUUID(),
  inputTokens: 100,
  maxOutputTokens: 200,
  timeoutMs: 5000,
  reservedMicros: 9,
  update: false,
  sources: [
    { kind: "discussion", reference: "review:9", version: DIGEST },
    { kind: "request", reference: 'request "7"\\é', version: DIGEST },
  ],
};

async function seedBrief(db: PgliteDatabase) {
  const { pullRequests } = createTenantRepository(fromDrizzle(db), GATE_CTX);
  const pull = await pullRequests.upsert({
    repoId: GATE_REPO_ID,
    repoSlug: "org/repo",
    prNumber: 7,
    state: PrStates.OPEN,
  });
  const stored = await insertOldBrief(db, {
    ...REVISION,
    installationId: GATE_CTX.installationId,
    pullRequestId: pull.id,
    headIndex: 1,
    bodyVersion: STORED_BODY_VERSION,
    body: "{}",
  });
  return { pullRequestId: pull.id, briefId: stored.id };
}

type SeededBrief = Awaited<ReturnType<typeof seedBrief>>;

async function saveOldAttempt(
  client: PGlite,
  { pullRequestId, briefId }: SeededBrief,
  state: string,
  inputs: object,
) {
  const { rows } = await client.query<{ id: string }>(
    `insert into combined_attempt
       (installation_id, pull_request_id, brief_id, reviewer_id, request_key, state, inputs)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning id::text`,
    [
      String(GATE_CTX.installationId),
      String(pullRequestId),
      String(briefId),
      String(GATE_REVIEWER),
      randomUUID(),
      state,
      JSON.stringify({
        sourceIds: ["1"],
        version: 1,
        inputs,
        grantId: "1",
        credential: { channel: "cookie", id: "1" },
        expiresAt: "2026-12-01T00:00:00.000Z",
      }),
    ],
  );
  const [row] = rows;
  expect.assert(row);
  return row.id;
}

it(
  "keeps stored attempts readable under their new request key",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { client, db } = await openOldDatabase(LAST_OLD_SHAPE);
    const seeded = await seedBrief(db);
    const { route: _route, ...unrouted } = ROUTED_INPUTS;
    const ids = [
      await saveOldAttempt(client, seeded, "failed", unrouted),
      await saveOldAttempt(client, seeded, "failed", ROUTED_INPUTS),
    ];

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const requests = createExplanationRequests(fromDrizzle(db), GATE_CTX);
    const routes = await Promise.all(
      ids.map(async (id) => {
        const request = await requests.read(BigInt(id));
        return request?.inputs.route;
      }),
    );
    expect(routes).toEqual([ROUTE, OTHER_ROUTE]);
  },
);

const OLD_OUTCOME = {
  id: "1",
  title: "Queue",
  explanation: "Delivery is unknown.",
  first: {
    kind: "code",
    path: "worker.ts",
    ref: REVISION.headSha,
    side: "new",
    hunk: 0,
    startId: 6,
    endId: 6,
    startLine: 2,
    endLine: 2,
    lines: ["send();"],
  },
  related: [],
  gaps: [],
};

async function saveOldResult(
  client: PGlite,
  attemptId: string,
  { version, answer }: { version: number; answer: object },
) {
  const body = {
    ...DIGESTS,
    ...OTHER_ROUTE,
    sources: ROUTED_INPUTS.sources.map((source) => ({
      ...source,
      observedAt: "2026-12-01T00:00:00.000Z",
    })),
    answer,
  };
  await client.query(
    `insert into combined_result
       (installation_id, brief_id, pull_request_id, attempt_id, body_version, body)
     select installation_id, brief_id, pull_request_id, id, $3, $2
       from combined_attempt where id = $1`,
    [attemptId, JSON.stringify(body), version],
  );
}

it(
  "takes the tone off a saved visual and leaves its words alone",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { client, db } = await openOldDatabase(WITH_TONES);
    const seeded = await seedBrief(db);
    const id = await saveOldAttempt(client, seeded, "completed", ROUTED_INPUTS);
    const quoted = 'Says {"a":1,"tone":"positive"} \u0000';
    const row = { label: quoted, result: "Sent" };
    const step = { label: "Send", detail: quoted };
    function buildAnswer(tone: object) {
      const visuals = [
        { kind: "results", caption: "Now", rows: [{ ...row, ...tone }] },
        { kind: "steps", caption: "Run", steps: [{ ...step, ...tone }, step] },
      ];
      const outcomes = visuals.map((visual, index) => ({
        ...OLD_OUTCOME,
        id: String(index + 1),
        visual,
      }));
      return { headline: "Saves are retried.", summary: "", outcomes };
    }
    const old = { version: 2, answer: buildAnswer({ tone: "negative" }) };
    await saveOldResult(client, id, old);

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const history = createExplanationHistory(fromDrizzle(db), GATE_CTX);
    const [result] = await history.results(seeded, async () => true);
    expect(result?.answer).toEqual(buildAnswer({}));
  },
);

it(
  "lays the choices of a saved visual side by side in a table",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { client, db } = await openOldDatabase(WITH_STATES);
    const seeded = await seedBrief(db);
    const inputs = ROUTED_INPUTS;
    const id = await saveOldAttempt(client, seeded, "completed", inputs);
    const sent = { label: 'The "daily" $1 \\1 report', result: "Sent" };
    const kept = { label: "Copy", result: "Kept" };
    const steps = [{ label: "Save" }, { label: "Send" }];
    const states = [
      { label: "On", rows: [sent, kept], note: "Once a day" },
      { label: "Off", rows: [{ ...sent, result: "Held" }] },
    ];
    function buildAnswer(choices: object) {
      const visuals = [choices, { kind: "steps", caption: "Run", steps }];
      const outcomes = visuals.map((visual, index) => ({
        ...OLD_OUTCOME,
        id: String(index + 1),
        visual,
      }));
      return { headline: "Reports can wait.", summary: "", outcomes };
    }
    const old = { kind: "states", caption: "Each setting", states };
    await saveOldResult(client, id, { version: 2, answer: buildAnswer(old) });

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const history = createExplanationHistory(fromDrizzle(db), GATE_CTX);
    const [result] = await history.results(seeded, async () => true);
    expect(result?.answer).toEqual(
      buildAnswer({
        kind: "table",
        caption: "Each setting",
        columns: ["Case", "On", "Off"],
        rows: [
          [sent.label, "Sent", "Held"],
          ["Copy", "Kept", "-"],
          ["Note", "Once a day", "-"],
        ],
      }),
    );
  },
);

it(
  "carries an old answer, request and policy through every step",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { client, db } = await openOldDatabase(BEFORE_VISUALS);
    const seeded = await seedBrief(db);
    await storePolicy(client, OLD_POLICY);
    const id = await saveOldAttempt(client, seeded, "completed", ROUTED_INPUTS);
    await saveOldResult(client, id, {
      version: 1,
      answer: {
        lead: "Saves are retried. Before, they were lost.",
        outcomes: [
          {
            ...OLD_OUTCOME,
            table: [
              ["Saved", "Line"],
              ["Yes", "9"],
            ],
          },
        ],
      },
    });

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const handle = fromDrizzle(db);
    expect(await readStoredPolicy(client, POLICY_KEY)).toEqual(NEXT_POLICY);
    const request = await createExplanationRequests(handle, GATE_CTX).read(
      BigInt(id),
    );
    expect(request?.inputs.route).toEqual(OTHER_ROUTE);
    const history = createExplanationHistory(handle, GATE_CTX);
    const results = await history.results(seeded, async () => true);
    expect(results).toMatchObject([
      {
        ...DIGESTS,
        ...OTHER_ROUTE,
        answer: {
          headline: "Saves are retried.",
          summary: "Before, they were lost.",
          outcomes: [
            {
              ...OLD_OUTCOME,
              visual: {
                kind: "table",
                columns: ["Saved", "Line"],
                rows: [["Yes", "9"]],
              },
            },
          ],
        },
      },
    ]);
  },
);
