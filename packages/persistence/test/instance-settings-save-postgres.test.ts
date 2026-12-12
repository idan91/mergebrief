// Saves of one setting sent together from many connections: the revision
// row's lock lets one in and refuses the rest as stale. PGlite runs one
// connection, so this suite runs only against a real Postgres named by
// MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset, red under CI.
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { closeDb, createDb, internal } from "../src/db/handle";
import { createInstanceSettingsStore } from "../src/stores/instance-settings";
import {
  SettingChangeKinds,
  SettingSaveFailures,
} from "../src/stores/instance-settings/types";
import { readTestPostgresUrl } from "../src/testing";
import { connectMigrated } from "./helpers";

const databaseUrl = readTestPostgresUrl(process.env);
const CONCURRENT_SAVES = 8;
const RACED_KEY = "raced-save-test";

describe.skipIf(databaseUrl === undefined)(
  "saves of one setting on real Postgres",
  () => {
    it("takes one save read at a revision and refuses the rest as stale", async () => {
      if (databaseUrl === undefined) {
        throw new Error("unreachable");
      }
      await closeDb(await connectMigrated(databaseUrl));
      const handle = createDb(databaseUrl, {
        maxConnections: CONCURRENT_SAVES,
      });
      const db = internal(handle);
      const deleteRacedSetting = sql`delete from instance_setting where key = ${RACED_KEY}`;
      await db.execute(deleteRacedSetting);

      try {
        const store = createInstanceSettingsStore(handle);
        const readRevision = await store.readRevision();
        const saves = await Promise.all(
          Array.from({ length: CONCURRENT_SAVES }, (_unused, value) =>
            store.save({
              change: {
                kind: SettingChangeKinds.SET_VALUE,
                key: RACED_KEY,
                value,
              },
              readRevision,
            }),
          ),
        );

        const taken = saves.filter((save) => save.ok);
        const refusals = saves.flatMap((save) => (save.ok ? [] : [save.error]));
        expect(taken).toHaveLength(1);
        expect(refusals).toEqual(
          Array.from(
            { length: CONCURRENT_SAVES - 1 },
            () => SettingSaveFailures.STALE,
          ),
        );
        expect(await store.readRevision()).toBe(readRevision + 1n);
      } finally {
        await db.execute(deleteRacedSetting);
        await closeDb(handle);
      }
    });
  },
);
