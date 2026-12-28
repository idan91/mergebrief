import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it, onTestFinished } from "vitest";
import {
  createExplanationHistory,
  type BriefRowId,
  type PullRequestRowId,
} from "../src";
import { fromDrizzle } from "../src/db/handle";
import { makeFixtureReviewer, MIGRATION_REPLAY_TIMEOUT_MS } from "./helpers";
import { MIGRATIONS, migrateThrough } from "./migrate-through";

const OWNER = makeFixtureReviewer();
const FIRST = {
  kind: "code",
  path: "worker.ts",
  ref: "head",
  side: "new",
  hunk: 0,
  startId: 6,
  endId: 6,
  startLine: 2,
  endLine: 2,
  lines: ['say("\\u0000 it\'s \u00e9");'],
};
const OUTCOME = {
  id: "1",
  title: "Queue",
  explanation: "Delivery is unknown.",
  first: FIRST,
  related: [],
  gaps: ["invalid-related"],
};
const RESULT = {
  mergeBaseSha: "base",
  briefDigest: "a",
  packetDigest: "b",
  configurationDigest: "c",
  promptDigest: "d",
  filterDigest: "e",
  provider: "p",
  model: "m",
  effort: "medium",
  sources: [
    {
      kind: "request",
      reference: "request",
      version: "v1",
      observedAt: "2026-12-20T00:00:00.000Z",
    },
  ],
};

async function openOlderStore() {
  const client = await PGlite.create();
  onTestFinished(() => client.close());
  const db = drizzle(client);
  await migrateThrough(db, "0017_combined_reservation");
  await client.exec(`
    insert into pull_request (owner_user_id, repo_id, pr_number, repo_slug, state, source)
      values (${OWNER}, 23, 34, 'tools/preview', 'open', 'url');
    insert into brief (pull_request_id, base_sha, head_sha, head_index, commit_count, provider, model, effort, used_group_ids, body_version, body)
      select id, 'base', 'head', 1, 1, 'p', 'm', 'medium', '{}', 1, '{}' from pull_request;
  `);
  return { client, db };
}

async function saveOlderBody(client: PGlite, key: string, body: object) {
  await client.query(
    `with attempt as (
      insert into combined_attempt (brief_id, pull_request_id, request_key, reviewer_id, state, inputs)
        select id, pull_request_id, $1, 12, 'completed', '{}' from brief
        returning id, brief_id, pull_request_id
    )
    insert into combined_result (brief_id, pull_request_id, attempt_id, body_version, body)
      select brief_id, pull_request_id, id, 1, $2 from attempt`,
    [key, JSON.stringify(body)],
  );
}

it(
  "carries saved explanations into the headline, summary and visual shape",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { client, db } = await openOlderStore();
    const table = [
      ["Saved", "Line"],
      ["No", "1"],
      ["Yes", "9"],
    ];
    await saveOlderBody(client, "two sentences", {
      ...RESULT,
      answer: {
        lead: "Version 2.1 keeps your place.\nBefore, it was lost. Always.",
        outcomes: [
          { ...OUTCOME, table },
          { ...OUTCOME, id: "2" },
        ],
      },
    });
    await saveOlderBody(client, "one sentence", {
      ...RESULT,
      answer: { lead: "Readers keep their place", outcomes: [OUTCOME] },
    });
    await saveOlderBody(client, "damaged", { missing: "answer" });
    await saveOlderBody(client, "undecodable", {
      ...RESULT,
      answer: { lead: "Half \ud83d and \u0000", outcomes: [OUTCOME] },
    });

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const history = createExplanationHistory(fromDrizzle(db), {
      ownerUserId: OWNER,
    });
    const { rows } = await client.query<{ id: string; pull: string }>(
      "select id::text, pull_request_id::text as pull from brief",
    );
    const [row] = rows;
    expect.assert(row);
    const target = {
      briefId: BigInt(row.id) as BriefRowId,
      pullRequestId: BigInt(row.pull) as PullRequestRowId,
    };
    const results = await history.results(target, async () => true);
    expect(results).toMatchObject([
      {
        ...RESULT,
        answer: {
          headline: "Readers keep their place",
          summary: "",
          outcomes: [OUTCOME],
        },
      },
      {
        ...RESULT,
        answer: {
          headline: "Version 2.1 keeps your place.",
          summary: "Before, it was lost. Always.",
          outcomes: [
            {
              ...OUTCOME,
              visual: {
                kind: "table",
                caption: "Queue",
                columns: ["Saved", "Line"],
                rows: [
                  ["No", "1"],
                  ["Yes", "9"],
                ],
              },
            },
            { ...OUTCOME, id: "2" },
          ],
        },
      },
    ]);
  },
);
