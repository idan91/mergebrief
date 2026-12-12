// The api's first use of the Instance settings: the one copy of the moved
// keys out of the config file, the line for a key the file still sets, and
// the error for an instance that names nobody.
import {
  loadInstanceConfig,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import { describe, expect, it } from "vitest";
import { testLogging } from "../../test/logging";
import { registerSharedPglite } from "../../test/shared-pglite";
import { openInstanceSettings } from "./first-boot";

const harness = registerSharedPglite();

interface FileLists {
  readonly users?: readonly bigint[];
  readonly accounts?: readonly bigint[];
  readonly operators?: readonly bigint[];
  readonly fileKeys?: readonly string[];
}

/** The zero-config Instance config with the access lists a file would add. */
function makeFile(lists: FileLists = {}): LoadedInstanceConfig {
  const zero = loadInstanceConfig(null);
  if (!zero.ok) {
    throw new Error("the zero-config Instance config failed to load");
  }
  return {
    ...zero.value,
    policy: {
      ...zero.value.policy,
      operatorIds: new Set(lists.operators),
      allowedAccess: {
        users: new Set(lists.users),
        accounts: new Set(lists.accounts),
      },
    },
    fileKeys: new Set(lists.fileKeys),
  };
}

async function openQuietly(file: LoadedInstanceConfig) {
  return openInstanceSettings(harness.handle, file, testLogging().logger);
}

describe("openInstanceSettings, the first-boot copy", () => {
  it("copies the file's two lists into the settings", async () => {
    const file = makeFile({ users: [4200n, 4100n], accounts: [9919n] });

    const opened = await openQuietly(file);

    const allowed = await opened.allowedAccess.read();
    expect([...allowed.users]).toEqual([4100n, 4200n]);
    expect([...allowed.accounts]).toEqual([9919n]);
  });

  it("never copies a second time, whatever the file says by then", async () => {
    await openQuietly(makeFile({ users: [4100n] }));

    const opened = await openQuietly(makeFile({ users: [4100n, 6600n] }));

    const allowed = await opened.allowedAccess.read();
    expect([...allowed.users]).toEqual([4100n]);
  });

  it("copies the file's daily cap and draft wait into the settings", async () => {
    const file = makeFile();
    const opened = await openQuietly({
      ...file,
      policy: {
        ...file.policy,
        spendPolicy: { maxGenerationsPerDay: 40 },
        draftPolicy: { debounceSeconds: 90 },
      },
    });

    expect(await opened.settingValues.read()).toMatchObject({
      dailyCap: 40,
      draftDebounceSeconds: 90,
    });
  });

  it("copies empty lists too, so a line added later is never read", async () => {
    await openQuietly(makeFile());

    const opened = await openQuietly(makeFile({ accounts: [9919n] }));

    const allowed = await opened.allowedAccess.read();
    expect(allowed.accounts.size).toBe(0);
  });
});

describe("openInstanceSettings, what it logs", () => {
  function readMessages(
    lines: ReturnType<typeof testLogging>["lines"],
    level: string,
  ): string[] {
    return lines()
      .filter((line) => line["level"] === level)
      .map((line) => String(line["msg"]));
  }

  it("warns once for each moved key the file still sets", async () => {
    const { logger, lines } = testLogging();
    const file = makeFile({
      operators: [583231n],
      fileKeys: ["operators", "allowed.users", "allowed.accounts"],
    });

    await openInstanceSettings(harness.handle, file, logger);

    const warnings = readMessages(lines, "warn");
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("allowed.users moved to Instance settings");
    expect(warnings[1]).toContain(
      "allowed.accounts moved to Instance settings",
    );
  });

  it("warns for a daily cap and a draft wait the file still sets", async () => {
    const { logger, lines } = testLogging();
    const file = makeFile({
      operators: [583231n],
      fileKeys: ["spend.maxGenerationsPerDay", "drafts.debounceSeconds"],
    });

    await openInstanceSettings(harness.handle, file, logger);

    expect(readMessages(lines, "warn")).toEqual([
      "api composition: spend.maxGenerationsPerDay moved to Instance settings and the config file's line is no longer read, so a change to it changes nothing; remove the line from mergebrief.config.yaml",
      "api composition: drafts.debounceSeconds moved to Instance settings and the config file's line is no longer read, so a change to it changes nothing; remove the line from mergebrief.config.yaml",
    ]);
  });

  it("warns about nothing when the file sets no moved key", async () => {
    const { logger, lines } = testLogging();

    await openInstanceSettings(
      harness.handle,
      makeFile({ operators: [583231n], fileKeys: ["operators"] }),
      logger,
    );

    expect(readMessages(lines, "warn")).toEqual([]);
  });

  it("logs an error when no Operator and no entry is named", async () => {
    const { logger, lines } = testLogging();

    await openInstanceSettings(harness.handle, makeFile(), logger);

    const errors = readMessages(lines, "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("names nobody");
  });

  it("logs no error once the file names an Operator", async () => {
    const { logger, lines } = testLogging();

    await openInstanceSettings(
      harness.handle,
      makeFile({ operators: [583231n] }),
      logger,
    );

    expect(readMessages(lines, "error")).toEqual([]);
  });

  it("logs no error when only the settings name an account", async () => {
    const { logger, lines } = testLogging();
    await openQuietly(makeFile({ accounts: [9919n] }));

    await openInstanceSettings(harness.handle, makeFile(), logger);

    expect(readMessages(lines, "error")).toEqual([]);
  });
});
