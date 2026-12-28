import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { PGlite } from "@electric-sql/pglite";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { asc, eq, sql } from "drizzle-orm";
import { PrStates } from "types/pull-requests";
import { expect, it, onTestFinished } from "vitest";
import { createTenantRepository } from "../src";
import { fromDrizzle } from "../src/db/handle";
import type { brief } from "../src/schema/brief";
import { explanationObservation } from "../src/schema/explanation";
import { describeRequest } from "../src/stores/explanation-history/observations";
import {
  MAX_OBSERVATION_LENGTH,
  ObservationSchema,
} from "../src/stores/explanation-history/schemas";
import { GATE_CTX, GATE_REPO_ID, MIGRATION_REPLAY_TIMEOUT_MS } from "./helpers";
import { MIGRATIONS, migrateThrough } from "./migrate-through";
import { insertOldBrief } from "./old-brief";

const LAST_OLD_SHAPE = "0023_saved_without_choice";
const BASE_SHA = "a".repeat(40);
const SHA_LENGTH = 40;
const WRITTEN_AT = new Date("2026-11-23T17:18:32.000Z");
const RECORDED_AT = new Date("2026-12-20T19:44:59.000Z");
const TITLE = "Add a banner";

const DESCRIPTIONS = {
  plain: "Shows a banner.",
  empty: "",
  escaped: 'A "quote", a \\ and a / then\r\n\ttabs\b\f\u0001\u001f\u007f',
  unicode: "caf\u00e9 \u2028\u2029 \u{1F600} <b>&amp;</b>",
  "at the limit": "x".repeat(MAX_OBSERVATION_LENGTH - TITLE.length - 1),
  "over the limit": "x".repeat(MAX_OBSERVATION_LENGTH),
};
const WIDE_DESCRIPTION = "\u{1F600}".repeat(MAX_OBSERVATION_LENGTH);

type StoredBrief = Awaited<ReturnType<typeof insertOldBrief>>;
type ObservationInsert = typeof explanationObservation.$inferInsert;
type OldObservation = Pick<
  ObservationInsert,
  "sourceKey" | "sourceVersion" | "body"
>;

async function openOldDatabase() {
  const client = await PGlite.create();
  onTestFinished(() => client.close());
  const db = drizzle(client);
  await migrateThrough(db, LAST_OLD_SHAPE);
  const { pullRequests } = createTenantRepository(fromDrizzle(db), GATE_CTX);
  const pull = await pullRequests.upsert({
    repoId: GATE_REPO_ID,
    repoSlug: "org/repo",
    prNumber: 7,
    state: PrStates.OPEN,
  });

  let headIndex = 0;
  async function storeBrief(body: object) {
    headIndex += 1;
    return insertOldBrief(db, {
      baseSha: BASE_SHA,
      headSha: String(headIndex).padStart(SHA_LENGTH, "0"),
      installationId: GATE_CTX.installationId,
      pullRequestId: pull.id,
      headIndex,
      bodyVersion: STORED_BODY_VERSION,
      body: JSON.stringify(body),
      createdAt: WRITTEN_AT,
    });
  }

  /** The table had another name when this database was written. */
  function storeOldRecord(row: StoredBrief, record: OldObservation) {
    return db.execute(sql`
      insert into combined_observation (
        installation_id, pull_request_id, brief_id, source_key,
        source_version, body, created_at
      ) values (
        ${row.installationId}, ${row.pullRequestId}, ${row.id},
        ${record.sourceKey}, ${record.sourceVersion}, ${record.body},
        ${RECORDED_AT.toISOString()}
      )`);
  }

  function readRecords(briefId: typeof brief.$inferSelect.id) {
    return db
      .select()
      .from(explanationObservation)
      .where(eq(explanationObservation.briefId, briefId))
      .orderBy(asc(explanationObservation.id));
  }

  return {
    storeBrief,
    storeOldRecord,
    readRecords,
    upgrade: () => migrate(db, { migrationsFolder: MIGRATIONS }),
  };
}

it(
  "gives an older brief the request record a new one is saved with",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { storeBrief, readRecords, upgrade } = await openOldDatabase();
    const stored = [];
    for (const [name, description] of Object.entries(DESCRIPTIONS)) {
      const row = await storeBrief({ pr: { title: TITLE, description } });
      stored.push({ name, row });
    }

    await upgrade();

    for (const { name, row } of stored) {
      const records = await readRecords(row.id);
      expect.soft(records, name).toEqual([
        {
          ...describeRequest(row.body),
          id: expect.any(BigInt),
          installationId: row.installationId,
          pullRequestId: row.pullRequestId,
          briefId: row.id,
          createdAt: WRITTEN_AT,
        },
      ]);
    }
  },
);

it(
  "cuts a long request of wide characters to a readable record",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { storeBrief, readRecords, upgrade } = await openOldDatabase();
    const pr = { title: TITLE, description: WIDE_DESCRIPTION };
    const row = await storeBrief({ pr });

    await upgrade();

    const [record] = await readRecords(row.id);
    const expected = describeRequest(row.body);
    expect(record?.sourceVersion).toBe(expected?.sourceVersion);
    const body = ObservationSchema.parse(JSON.parse(record?.body ?? "null"));
    expect(body.limited).toBe(true);
    expect(body.text.startsWith(TITLE)).toBe(true);
  },
);

it(
  "leaves an existing record and an unreadable request alone",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { storeBrief, storeOldRecord, readRecords, upgrade } =
      await openOldDatabase();
    const pr = { title: TITLE, description: DESCRIPTIONS.plain };
    const recorded = await storeBrief({ pr });
    const request = describeRequest(recorded.body);
    expect.assert(request);
    await storeOldRecord(recorded, request);
    const unreadable = [
      await storeBrief({}),
      await storeBrief({ pr: { title: TITLE } }),
      await storeBrief({ pr: { title: TITLE, description: null } }),
    ];

    await upgrade();

    expect(await readRecords(recorded.id)).toEqual([
      {
        ...request,
        id: expect.any(BigInt),
        installationId: recorded.installationId,
        pullRequestId: recorded.pullRequestId,
        briefId: recorded.id,
        createdAt: RECORDED_AT,
      },
    ]);
    for (const { id } of unreadable) {
      expect(await readRecords(id)).toEqual([]);
    }
  },
);

it(
  "removes stored discussion and keeps the request record",
  { timeout: MIGRATION_REPLAY_TIMEOUT_MS },
  async () => {
    const { storeBrief, storeOldRecord, readRecords, upgrade } =
      await openOldDatabase();
    const pr = { title: TITLE, description: DESCRIPTIONS.plain };
    const row = await storeBrief({ pr });
    const reference = "comment:1";
    const text = "Someone's words, since deleted on GitHub";
    await storeOldRecord(row, {
      sourceKey: reference,
      sourceVersion: "v1",
      body: JSON.stringify({ kind: "discussion", reference, text }),
    });

    await upgrade();

    const records = await readRecords(row.id);
    expect(records.map((record) => record.sourceKey)).toEqual(["request"]);
  },
);
