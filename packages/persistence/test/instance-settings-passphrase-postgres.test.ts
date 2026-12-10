// Wrong passphrase tries from many connections at once count against one
// row lock. PGlite runs one connection, so this suite runs only against a
// real Postgres named by MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when
// unset, red under CI.
import { sql } from "drizzle-orm";
import { SettingsPassphraseLimits } from "types/settings-passphrase";
import { describe, expect, it } from "vitest";
import { closeDb, createDb, internal } from "../src/db/handle";
import { createInstanceSettingsStore } from "../src/stores/instance-settings";
import { PassphraseTryOutcomes } from "../src/stores/instance-settings/types";
import { readTestPostgresUrl } from "../src/testing";
import { connectMigrated } from "./helpers";

const databaseUrl = readTestPostgresUrl(process.env);
const CONCURRENT_TRIES = 12;
const POOL_SIZE = CONCURRENT_TRIES;
const NOW = new Date("2026-12-10T12:00:00.000Z");

describe.skipIf(databaseUrl === undefined)(
  "the passphrase lock on real Postgres",
  () => {
    it("counts exactly the limit of concurrent wrong tries", async () => {
      if (databaseUrl === undefined) {
        throw new Error("unreachable");
      }
      await closeDb(await connectMigrated(databaseUrl));
      const handle = createDb(databaseUrl, { maxConnections: POOL_SIZE });
      const db = internal(handle);
      await db.execute(sql`delete from settings_passphrase_lock`);

      try {
        const store = createInstanceSettingsStore(handle);
        const answers = await Promise.all(
          Array.from({ length: CONCURRENT_TRIES }, () =>
            store.tryPassphrase({ now: NOW, isCorrect: () => false }),
          ),
        );

        const outcomes = answers.map((answer) => answer.outcome);
        const wrong = outcomes.filter(
          (outcome) => outcome === PassphraseTryOutcomes.WRONG,
        );
        const locked = outcomes.filter(
          (outcome) => outcome === PassphraseTryOutcomes.LOCKED,
        );
        expect(wrong).toHaveLength(SettingsPassphraseLimits.MAX_WRONG_TRIES);
        expect(locked).toHaveLength(
          CONCURRENT_TRIES - SettingsPassphraseLimits.MAX_WRONG_TRIES,
        );
      } finally {
        await db.execute(sql`delete from settings_passphrase_lock`);
        await closeDb(handle);
      }
    });
  },
);
