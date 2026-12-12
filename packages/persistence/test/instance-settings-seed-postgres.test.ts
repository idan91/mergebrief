// Many processes booting at once each try the first-boot copy of the moved
// values. PGlite runs one connection, so this suite runs only against a real
// Postgres named by MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset,
// red under CI. Instance settings are instance-wide, so it runs on a database
// of its own.
import { InstanceConfigKeys } from "types/instance-config";
import { describe, expect, it } from "vitest";
import { closeDb, createDb } from "../src/db/handle";
import { createInstanceSettingsStore } from "../src/stores/instance-settings";
import { readTestPostgresUrl } from "../src/testing";
import { registerOwnPostgres } from "./helpers";

const databaseUrl = readTestPostgresUrl(process.env);
const own = registerOwnPostgres(databaseUrl);
const CONCURRENT_BOOTS = 12;
const SEEDS = [
  { key: InstanceConfigKeys.DAILY_CAP, value: 300 },
  { key: InstanceConfigKeys.DRAFT_DEBOUNCE, value: null },
];

describe.skipIf(databaseUrl === undefined)(
  "the first-boot copy on real Postgres",
  () => {
    it("copies each value once when many boots seed together", async () => {
      const handle = createDb(own.url, { maxConnections: CONCURRENT_BOOTS });

      try {
        const store = createInstanceSettingsStore(handle);
        const copies = await Promise.allSettled(
          Array.from({ length: CONCURRENT_BOOTS }, () =>
            store.seedValues(SEEDS),
          ),
        );

        const failed = copies.filter((copy) => copy.status === "rejected");
        const writers = copies.filter(
          (copy) => copy.status === "fulfilled" && copy.value.length > 0,
        );
        expect(failed).toEqual([]);
        expect(writers).toEqual([
          {
            status: "fulfilled",
            value: [
              InstanceConfigKeys.DAILY_CAP,
              InstanceConfigKeys.DRAFT_DEBOUNCE,
            ],
          },
        ]);
        const reading = await store.read();
        expect(reading.revision).toBe(1n);
        expect(reading.settings.get(InstanceConfigKeys.DAILY_CAP)).toBe(300);
      } finally {
        await closeDb(handle);
      }
    });
  },
);
