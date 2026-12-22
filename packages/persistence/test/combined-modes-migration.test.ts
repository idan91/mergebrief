import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { combinedPolicySchema } from "brief-core/combined-policy";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { PrStates } from "types/pull-requests";
import { expect, it, onTestFinished } from "vitest";
import { createCombinedHistory, createTenantRepository } from "../src";
import { fromDrizzle } from "../src/db/handle";
import { brief } from "../src/schema/brief";
import { createCombinedRequests } from "../src/stores/combined-request";
import {
  GATE_CTX,
  GATE_REPO_ID,
  GATE_REVIEWER,
  MIGRATION_REPLAY_TIMEOUT_MS,
} from "./helpers";
import { MIGRATIONS, migrateThrough } from "./migrate-through";

const LAST_OLD_SHAPE = "0018_combined_answer_visual";
const BEFORE_VISUALS = "0017_combined_reservation";
const ROUTE = { provider: "openai", model: "gpt-6.3-astra", effort: "medium" };
const REPO = "11";
const OTHER_REPO = "12";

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
  allowUnpricedSubscription: false,
  daily: {},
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
  mode: "on-demand",
  allRepositories: false,
  repositories: [REPO, OTHER_REPO],
  route: ROUTE,
};

const HIDDEN = { repoId: REPO, display: false };
const OTHER = { repoId: OTHER_REPO };

const POLICY_CASES = [
  {
    name: "first explanations only",
    old: { ...OLD_POLICY, updates: false },
    next: NEXT_POLICY,
  },
  {
    name: "every repository on the brief generator",
    old: { ...OLD_POLICY, useGenerator: true, allRepositories: true },
    next: {
      mode: "on-demand",
      allRepositories: true,
      repositories: [REPO, OTHER_REPO],
    },
  },
  {
    name: "saved answers with no requests",
    old: { ...OLD_POLICY, initial: false, updates: false },
    next: { ...NEXT_POLICY, mode: "off" },
  },
  {
    name: "hidden answers",
    old: { ...OLD_POLICY, display: false },
    next: { ...NEXT_POLICY, mode: "off" },
  },
  {
    name: "every repository except a listed one",
    old: {
      ...OLD_POLICY,
      allRepositories: true,
      repositories: [HIDDEN, OTHER],
    },
    next: { ...NEXT_POLICY, repositories: [OTHER_REPO] },
  },
  {
    name: "every repository except the only listed one",
    old: { ...OLD_POLICY, allRepositories: true, repositories: [HIDDEN] },
    next: { ...NEXT_POLICY, mode: "off", repositories: [] },
  },
  {
    name: "a listed repository that could request nothing",
    old: {
      ...OLD_POLICY,
      updates: false,
      repositories: [{ repoId: REPO, initial: false }, OTHER],
    },
    next: { ...NEXT_POLICY, repositories: [OTHER_REPO] },
  },
  {
    name: "no listed repository",
    old: { ...OLD_POLICY, repositories: [] },
    next: { ...NEXT_POLICY, repositories: [] },
  },
];

async function readStoredPolicy(client: PGlite): Promise<unknown> {
  const { rows } = await client.query<{ value: string }>(
    "select value from instance_setting where key = 'combined-policy'",
  );
  return JSON.parse(rows[0]?.value ?? "null");
}

it(
  "carries a stored policy to a mode that allows no more than before",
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
      await client.query(
        `insert into instance_setting (key, value, changed_at_revision)
         values ('combined-policy', $1, 4)
         on conflict (key) do update set value = excluded.value`,
        [JSON.stringify(old)],
      );
      await client.query(statement);
      const stored = await readStoredPolicy(client);
      const valid = combinedPolicySchema.safeParse(stored).success;
      expect({ name, stored, valid }).toEqual({
        name,
        stored: next,
        valid: true,
      });

      await client.query(statement);
      const replayed = await readStoredPolicy(client);
      expect({ name, replayed }).toEqual({ name, replayed: next });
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
  const [stored] = await db
    .insert(brief)
    .values({
      ...REVISION,
      installationId: GATE_CTX.installationId,
      pullRequestId: pull.id,
      headIndex: 1,
      commitCount: 1,
      provider: "anthropic",
      model: "test",
      effort: "high",
      usedGroupIds: [],
      bodyVersion: STORED_BODY_VERSION,
      body: "{}",
    })
    .returning({ id: brief.id });
  expect.assert(stored);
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

    const requests = createCombinedRequests(fromDrizzle(db), GATE_CTX);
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

it(
  "carries an old answer, request and policy through every step",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { client, db } = await openOldDatabase(BEFORE_VISUALS);
    const seeded = await seedBrief(db);
    await client.query(
      `insert into instance_setting (key, value, changed_at_revision)
       values ('combined-policy', $1, 4)`,
      [JSON.stringify(OLD_POLICY)],
    );
    const id = await saveOldAttempt(client, seeded, "completed", ROUTED_INPUTS);
    const body = {
      ...DIGESTS,
      ...OTHER_ROUTE,
      sources: ROUTED_INPUTS.sources.map((source) => ({
        ...source,
        observedAt: "2026-12-01T00:00:00.000Z",
      })),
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
    };
    await client.query(
      `insert into combined_result
         (installation_id, brief_id, pull_request_id, attempt_id, body_version, body)
       select installation_id, brief_id, pull_request_id, id, 1, $2
         from combined_attempt where id = $1`,
      [id, JSON.stringify(body)],
    );

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const handle = fromDrizzle(db);
    expect(await readStoredPolicy(client)).toEqual(NEXT_POLICY);
    const request = await createCombinedRequests(handle, GATE_CTX).read(
      BigInt(id),
    );
    expect(request?.inputs.route).toEqual(OTHER_ROUTE);
    const history = createCombinedHistory(handle, GATE_CTX);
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
