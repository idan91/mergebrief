import { describe, expect, it } from "vitest";

import { UnknownValues } from "@web/utils/open-enum/types";
import type { InstanceConfigReadout } from "../../types";
import {
  deriveMeterFillPercent,
  deriveSpendReading,
  hasReadFailedSince,
  indexConfigEntries,
  listLeftovers,
  listPresentKeys,
  isPassphraseOn,
  pickFocusAfterRemoval,
} from "./utils";

const DAY_START = "2026-10-19T00:00:00.000Z";
const RESETS_AT = "2026-10-20T00:00:00.000Z";
const NOW = new Date("2026-10-19T18:00:00.000Z");

function stubView(startedRuns: number, cap?: number) {
  const view = { startedRuns, dayStartedAt: DAY_START, resetsAt: RESETS_AT };
  const shaped = cap === undefined ? view : { ...view, cap };
  return shaped;
}

describe("deriveSpendReading", () => {
  it.each([
    { name: "no cap as uncapped", view: stubView(37), level: "uncapped" },
    { name: "under 80% as clear", view: stubView(39, 50), level: "clear" },
    { name: "80% and over as near", view: stubView(40, 50), level: "near" },
    {
      name: "the whole cap as capped",
      view: stubView(50, 50),
      level: "capped",
    },
    { name: "past the cap as capped", view: stubView(53, 50), level: "capped" },
  ])("reads $name", ({ view, level }) => {
    expect(deriveSpendReading(view, NOW, "en", "UTC").level).toBe(level);
  });

  it("names the reset in the viewer's zone and in UTC", () => {
    const reading = deriveSpendReading(
      stubView(3, 50),
      NOW,
      "en",
      "Europe/Berlin",
    );

    expect(reading).toMatchObject({
      resetLocal: "02:00",
      resetUtc: "00:00",
      localIsUtc: false,
      readAtLocal: "20:00",
    });
  });

  it("says one time when the viewer's zone is UTC", () => {
    const reading = deriveSpendReading(stubView(3, 50), NOW, "en", "UTC");

    expect(reading.localIsUtc).toBe(true);
  });

  it("counts the reset down in hours", () => {
    const reading = deriveSpendReading(stubView(3, 50), NOW, "en", "UTC");

    expect(reading.resetRelative).toBe("in 6 hours");
  });

  it("counts the last hour down in minutes", () => {
    const lastHour = new Date("2026-10-19T23:35:00.000Z");

    const reading = deriveSpendReading(stubView(3, 50), lastHour, "en", "UTC");

    expect(reading.resetRelative).toBe("in 25 minutes");
  });

  it("never counts down past the reset", () => {
    const late = new Date("2026-10-20T00:00:30.000Z");

    const reading = deriveSpendReading(stubView(3, 50), late, "en", "UTC");

    expect(reading.resetRelative).toBe("in 1 minute");
  });
});

describe("deriveMeterFillPercent", () => {
  it("fills the share of the cap started", () => {
    expect(deriveMeterFillPercent(37, 50)).toBe(74);
  });

  it("leaves the track empty before the first run", () => {
    expect(deriveMeterFillPercent(0, 300)).toBe(0);
  });

  it("fills the track at the cap and past it", () => {
    expect(deriveMeterFillPercent(50, 50)).toBe(100);
    expect(deriveMeterFillPercent(53, 50)).toBe(100);
  });

  it("reads a zero cap as full", () => {
    expect(deriveMeterFillPercent(0, 0)).toBe(100);
  });
});

describe("listLeftovers", () => {
  it("lists each config file line still set for a moved key, in key order", () => {
    const readout = {
      revision: "7",
      keys: [
        { key: "operators", livesIn: "file" },
        {
          key: "allowed-users",
          livesIn: "database",
          leftover: "allowed.users",
        },
        { key: "unknown", livesIn: "database", leftover: "spend.cap" },
        {
          key: "allowed-accounts",
          livesIn: "database",
          leftover: "allowed.accounts",
        },
      ],
      generatorProviders: [],
    } as const;

    expect(listLeftovers(readout).lines).toEqual([
      "allowed.users",
      "spend.cap",
      "allowed.accounts",
    ]);
  });

  it("lists a line two keys name once, at the first of them", () => {
    const readout = {
      revision: "7",
      keys: [
        {
          key: "jira-token",
          livesIn: "database",
          leftover: "contextSources.jira",
        },
        {
          key: "daily-cap",
          livesIn: "database",
          leftover: "spend.maxGenerationsPerDay",
        },
        {
          key: "jira-email",
          livesIn: "database",
          leftover: "contextSources.jira",
        },
      ],
      generatorProviders: [],
    } as const;

    expect(listLeftovers(readout).lines).toEqual([
      "contextSources.jira",
      "spend.maxGenerationsPerDay",
    ]);
  });

  it("lists each environment variable still set once, apart from the lines", () => {
    const readout = {
      revision: "7",
      keys: [
        {
          key: "anthropic-key",
          livesIn: "database",
          leftoverVariable: "ANTHROPIC_API_KEY",
        },
        {
          key: "openai-key",
          livesIn: "database",
          leftoverVariable: "ANTHROPIC_API_KEY",
        },
        {
          key: "url-fallback-token",
          livesIn: "database",
          leftover: "contextSources.github",
          leftoverVariable: "MERGEBRIEF_URL_FALLBACK_TOKEN",
        },
      ],
      generatorProviders: [],
    } as const;

    expect(listLeftovers(readout)).toEqual({
      lines: ["contextSources.github"],
      variables: ["ANTHROPIC_API_KEY", "MERGEBRIEF_URL_FALLBACK_TOKEN"],
    });
  });

  it("lists nothing when no moved key's line or variable is left", () => {
    const readout = {
      revision: "7",
      keys: [{ key: "operators", livesIn: "file" }],
      generatorProviders: [],
    } as const;

    expect(listLeftovers(readout)).toEqual({ lines: [], variables: [] });
  });
});

describe("listPresentKeys", () => {
  it("lists the keys the read sent, in the order asked", () => {
    const entries = indexConfigEntries({
      revision: "7",
      keys: [
        { key: "operators", livesIn: "file" },
        { key: "update-check-url", livesIn: "default" },
      ],
      generatorProviders: [],
    });

    const present = listPresentKeys(
      ["update-check-url", "settings-passphrase", "operators"],
      entries,
    );

    expect(present.map((row) => row.configKey)).toEqual([
      "update-check-url",
      "operators",
    ]);
    expect(present[1]?.entry.livesIn).toBe("file");
  });
});

describe("isPassphraseOn", () => {
  function readPassphrase(scalar: unknown): InstanceConfigReadout {
    const value = { type: "scalar", scalar };
    return {
      revision: "7",
      keys: [{ key: "settings-passphrase", livesIn: "environment", value }],
      generatorProviders: [],
    } as InstanceConfigReadout;
  }

  it("is on only where the read says the passphrase is set", () => {
    expect(isPassphraseOn(indexConfigEntries(readPassphrase(true)))).toBe(true);
    expect(isPassphraseOn(indexConfigEntries(readPassphrase(false)))).toBe(
      false,
    );
  });

  it("counts a missing or unreadable key, or no read yet, as off", () => {
    const withheld = {
      revision: "7",
      keys: [
        {
          key: "settings-passphrase",
          livesIn: UnknownValues.UNKNOWN,
          value: { type: UnknownValues.UNKNOWN },
        },
      ],
      generatorProviders: [],
    } as InstanceConfigReadout;

    expect(isPassphraseOn(undefined)).toBe(false);
    expect(
      isPassphraseOn(
        indexConfigEntries({ revision: "7", keys: [], generatorProviders: [] }),
      ),
    ).toBe(false);
    expect(isPassphraseOn(indexConfigEntries(withheld))).toBe(false);
    expect(isPassphraseOn(indexConfigEntries(readPassphrase("on")))).toBe(
      false,
    );
  });
});

describe("hasReadFailedSince", () => {
  const MOUNTED_AT = 1_000;

  it.each([
    { name: "a failure since the mount", errorUpdatedAt: 1_500, failed: true },
    { name: "no failure yet", errorUpdatedAt: 0, failed: false },
    {
      name: "another reader's older failure",
      errorUpdatedAt: 400,
      failed: false,
    },
  ])("reads $name", ({ errorUpdatedAt, failed }) => {
    const read = { data: undefined, errorUpdatedAt };

    expect(hasReadFailedSince(read, MOUNTED_AT)).toBe(failed);
  });

  it("reads a read that holds data as not failed", () => {
    const read = { data: { connections: [] }, errorUpdatedAt: 1_500 };

    expect(hasReadFailedSince(read, MOUNTED_AT)).toBe(false);
  });
});

describe("pickFocusAfterRemoval", () => {
  it("lands on the next row, else the one before, else nowhere", () => {
    const ids = ["1", "2", "3"];

    expect(pickFocusAfterRemoval(ids, "1")).toBe("2");
    expect(pickFocusAfterRemoval(ids, "3")).toBe("2");
    expect(pickFocusAfterRemoval(["1"], "1")).toBeUndefined();
    expect(pickFocusAfterRemoval(ids, "404")).toBeUndefined();
  });
});
