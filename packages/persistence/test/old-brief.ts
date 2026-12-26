import { eq, getTableColumns, sql } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { expect } from "vitest";
import { brief } from "../src/schema/brief";

const { opensAt: _addedLater, ...OLD_COLUMNS } = getTableColumns(brief);

type BriefInsert = typeof brief.$inferInsert;
type OldBriefInput = Pick<
  BriefInsert,
  "pullRequestId" | "baseSha" | "headSha" | "headIndex" | "body" | "bodyVersion"
> & { readonly installationId: bigint; readonly createdAt?: Date };

/** Drizzle names every column of today's table, which a database at an older migration lacks. */
export async function insertOldBrief(db: PgliteDatabase, input: OldBriefInput) {
  const createdAt = (input.createdAt ?? new Date()).toISOString();
  await db.execute(sql`
    insert into brief (
      installation_id, pull_request_id, base_sha, head_sha, head_index,
      commit_count, provider, model, effort, used_group_ids, body_version,
      body, created_at
    ) values (
      ${input.installationId}, ${input.pullRequestId}, ${input.baseSha},
      ${input.headSha}, ${input.headIndex}, 1, 'anthropic', 'test', 'high',
      '{}', ${input.bodyVersion}, ${input.body}, ${createdAt}
    )`);
  return readOldBrief(db, input.headSha);
}

export async function readOldBrief(db: PgliteDatabase, headSha: string) {
  const [row] = await db
    .select(OLD_COLUMNS)
    .from(brief)
    .where(eq(brief.headSha, headSha));
  expect.assert(row);
  return row;
}
