// What the Inbox list costs on a history of merged pull requests, read from
// Postgres's own account of the statements it ran: how often each derived
// fact is looked up, and how many row pairs a join compares.
import { drizzle } from "drizzle-orm/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { fromDrizzle } from "../src/db/handle";
import { createInboxStore } from "../src/index";
import {
  isInstallationId,
  isRepoId,
  isReviewerId,
  type InstallationId,
  type RepoId,
  type ReviewerId,
} from "../src/types";
import {
  brandWith,
  makeInboxListInput,
  registerSharedPglite,
  type InboxReach,
} from "./helpers";

const shared = registerSharedPglite();

const TENANT: InstallationId = brandWith(isInstallationId, 10n);
const REPO: RepoId = brandWith(isRepoId, 100n);
const VIEWER: ReviewerId = brandWith(isReviewerId, 501n);
const REACH: InboxReach = {
  installationIds: [TENANT],
  allowedRepoIds: [REPO],
  ownerUserId: VIEWER,
  reviewerId: VIEWER,
};

const OPEN_ROWS = 5;
const MERGED_ROWS = 300;
const ARCHIVED_ROWS = 100;
/** The page, and every total with the repositories: one statement each, so the totals share a snapshot. */
const LIST_STATEMENTS = 2;
/** The latest brief, and the one the viewer's submitted review names. */
const BRIEF_LOOKUPS_PER_ROW = 2;

const planNodeSchema = z.object({
  "Relation Name": z.string().optional(),
  "Actual Loops": z.number(),
  "Rows Removed by Join Filter": z.number().default(0),
  get Plans() {
    return z.array(planNodeSchema).default([]);
  },
});
type PlanNode = z.infer<typeof planNodeSchema>;

const explainedSchema = z.object({
  "QUERY PLAN": z.tuple([z.object({ Plan: planNodeSchema })]),
});

/** `OPEN_ROWS` open rows and `MERGED_ROWS` merged ones, each with a brief and the viewer's checkpoint. */
async function seedHistory(): Promise<void> {
  await shared.client.exec(`
    insert into pull_request (installation_id, repo_id, pr_number, title, state, closed_at)
    select ${TENANT}, ${REPO}, n, 'PR ' || n,
      case when n <= ${OPEN_ROWS} then 'open' else 'merged' end,
      case when n > ${OPEN_ROWS} then now() end
    from generate_series(1, ${OPEN_ROWS + MERGED_ROWS}) n;
    insert into brief (installation_id, pull_request_id, base_sha, head_sha, head_index, commit_count, provider, model, effort, body, body_version, used_group_ids)
    select installation_id, id, 'base', 'head-' || id, 1, 1, 'stub', 'stub', 'low', '{}', 1, '{}' from pull_request;
    insert into checkpoint (installation_id, pull_request_id, reviewer_id, reviewer_login, last_submitted_sha, submitted_at)
    select installation_id, id, ${VIEWER}, 'octocat', 'head-' || id, now() from pull_request;
    insert into inbox_archive (installation_id, pull_request_id, reviewer_id, head_sha)
    select installation_id, id, ${VIEWER}, 'head-' || id from pull_request
    where state = 'merged' order by pr_number limit ${ARCHIVED_ROWS};
    analyze;
  `);
}

function listNodes(node: PlanNode): PlanNode[] {
  return [node, ...node.Plans.flatMap(listNodes)];
}

/** Every plan node of the statements one Inbox list runs, with its actual figures. */
async function readListPlan(): Promise<PlanNode[]> {
  const statements: { query: string; params: unknown[] }[] = [];
  const logged = drizzle(shared.client, {
    logger: {
      logQuery(query, params) {
        statements.push({ query, params });
      },
    },
  });
  const page = await createInboxStore(fromDrizzle(logged)).list(
    makeInboxListInput(REACH),
  );
  expect(page).toMatchObject({
    total: OPEN_ROWS,
    archivedTotal: ARCHIVED_ROWS,
    counts: { reviewed: OPEN_ROWS },
  });

  expect(statements).toHaveLength(LIST_STATEMENTS);

  const nodes: PlanNode[] = [];
  for (const { query, params } of statements) {
    const explained = await shared.client.query(
      `explain (analyze, format json) ${query}`,
      params,
    );
    const [{ Plan: root }] = explainedSchema.parse(explained.rows[0])[
      "QUERY PLAN"
    ];
    nodes.push(...listNodes(root));
  }
  return nodes;
}

function countLookups(nodes: readonly PlanNode[], relation: string): number {
  return nodes
    .filter((node) => node["Relation Name"] === relation)
    .reduce((sum, node) => sum + node["Actual Loops"], 0);
}

describe("createInboxStore.list, the cost of merged pull requests", () => {
  beforeEach(seedHistory);

  it("looks up no review for a merged row", async () => {
    const nodes = await readListPlan();

    const lookups = countLookups(nodes, "checkpoint");

    expect(lookups).toBeGreaterThan(0);
    expect(lookups).toBeLessThanOrEqual(OPEN_ROWS * LIST_STATEMENTS);
  });

  it("looks up no brief for a merged row outside the archive", async () => {
    const nodes = await readListPlan();

    const lookups = countLookups(nodes, "brief");

    expect(lookups).toBeGreaterThan(0);
    expect(lookups).toBeLessThanOrEqual(
      ARCHIVED_ROWS + OPEN_ROWS * LIST_STATEMENTS * BRIEF_LOOKUPS_PER_ROW,
    );
  });

  it("checks the archive without comparing every viewable row to it", async () => {
    const nodes = await readListPlan();

    const compared = nodes.reduce(
      (sum, node) => sum + node["Rows Removed by Join Filter"],
      0,
    );

    expect(compared).toBeLessThanOrEqual(OPEN_ROWS * ARCHIVED_ROWS);
  });
});
