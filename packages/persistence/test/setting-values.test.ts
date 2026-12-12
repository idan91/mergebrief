// The two single values that moved out of the config file: their stored
// shape, the one parser every reader uses, and the first-boot copy both
// processes make.
import { InstanceConfigKeys } from "types/instance-config";
import { DailyCaps } from "types/instance-settings";
import { describe, expect, it } from "vitest";
import { internal } from "../src/db/handle";
import { createInstanceSettingsStore } from "../src/stores/instance-settings";
import {
  readSettingValues,
  seedSettingValues,
  selectDailyCap,
  type OwnedSettingValues,
} from "../src/stores/instance-settings/setting-values";
import { SettingChangeKinds } from "../src/stores/instance-settings/types";
import { captureLogLines, registerSharedPglite } from "./helpers";

const shared = registerSharedPglite();

const FILE_DEFAULTS = { maxGenerationsPerDay: 300, debounceSeconds: null };

const OWNED_VALUES: OwnedSettingValues = {
  seeds: [
    ["owned-shape", { mode: "plain" }],
    ["owned-knob", null],
  ],
  listUnreadableKeys: () => [],
};

async function saveRawCap(value: string | number): Promise<void> {
  await createInstanceSettingsStore(shared.handle).save({
    change: {
      kind: SettingChangeKinds.SET_VALUE,
      key: InstanceConfigKeys.DAILY_CAP,
      value,
    },
    readRevision: 0n,
  });
}

describe("readSettingValues", () => {
  it("reads a stored cap, the word unlimited and a draft wait", () => {
    const capped = readSettingValues(
      new Map<string, unknown>([
        [InstanceConfigKeys.DAILY_CAP, 40],
        [InstanceConfigKeys.DRAFT_DEBOUNCE, 90],
      ]),
    );
    const lifted = readSettingValues(
      new Map<string, unknown>([
        [InstanceConfigKeys.DAILY_CAP, DailyCaps.UNLIMITED],
        [InstanceConfigKeys.DRAFT_DEBOUNCE, null],
      ]),
    );

    expect(capped).toEqual({
      values: { dailyCap: 40, draftDebounceSeconds: 90 },
      unreadableKeys: [],
    });
    expect(lifted.values).toEqual({
      dailyCap: DailyCaps.UNLIMITED,
      draftDebounceSeconds: null,
    });
  });

  it("reads a key with no row as its built-in default", () => {
    const read = readSettingValues(new Map());

    expect(read).toEqual({
      values: { dailyCap: DailyCaps.DEFAULT, draftDebounceSeconds: null },
      unreadableKeys: [],
    });
  });

  it("never lifts the cap for a stored value that does not parse", () => {
    const read = readSettingValues(
      new Map<string, unknown>([
        [InstanceConfigKeys.DAILY_CAP, "lots"],
        [InstanceConfigKeys.DRAFT_DEBOUNCE, -5],
      ]),
    );

    expect(read).toEqual({
      values: { dailyCap: DailyCaps.DEFAULT, draftDebounceSeconds: null },
      unreadableKeys: [
        InstanceConfigKeys.DAILY_CAP,
        InstanceConfigKeys.DRAFT_DEBOUNCE,
      ],
    });
  });

  it("reads a fractional or zero cap as unreadable", () => {
    const fraction = readSettingValues(
      new Map<string, unknown>([[InstanceConfigKeys.DAILY_CAP, 2.5]]),
    );
    const zero = readSettingValues(
      new Map<string, unknown>([[InstanceConfigKeys.DAILY_CAP, 0]]),
    );

    expect(fraction.values.dailyCap).toBe(DailyCaps.DEFAULT);
    expect(zero.unreadableKeys).toEqual([InstanceConfigKeys.DAILY_CAP]);
  });
});

describe("selectDailyCap", () => {
  it("reads the stored cap, and the default when there is none", async () => {
    const db = internal(shared.handle);
    const none = await selectDailyCap(db);
    await saveRawCap(12);

    expect(none).toBe(DailyCaps.DEFAULT);
    expect(await selectDailyCap(db)).toBe(12);
  });

  it("reads a stored cap of the wrong shape as the default", async () => {
    await saveRawCap("lots");

    expect(await selectDailyCap(internal(shared.handle))).toBe(
      DailyCaps.DEFAULT,
    );
  });

  it("reads a key that holds a list as the default", async () => {
    await createInstanceSettingsStore(shared.handle).seedLists([
      { listKey: InstanceConfigKeys.DAILY_CAP, entries: [] },
    ]);

    expect(await selectDailyCap(internal(shared.handle))).toBe(
      DailyCaps.DEFAULT,
    );
  });
});

describe("seedSettingValues", () => {
  it("copies the file's cap and draft wait on the first boot", async () => {
    const { log } = captureLogLines();

    await seedSettingValues(
      shared.handle,
      { maxGenerationsPerDay: 40, debounceSeconds: 120 },
      log,
    );

    const reading = await createInstanceSettingsStore(shared.handle).read();
    expect(reading.settings.get(InstanceConfigKeys.DAILY_CAP)).toBe(40);
    expect(reading.settings.get(InstanceConfigKeys.DRAFT_DEBOUNCE)).toBe(120);
  });

  it("stores no cap as unlimited and no draft wait as null", async () => {
    const { log } = captureLogLines();

    await seedSettingValues(
      shared.handle,
      { maxGenerationsPerDay: null, debounceSeconds: null },
      log,
    );

    const reading = await createInstanceSettingsStore(shared.handle).read();
    expect(reading.settings.get(InstanceConfigKeys.DAILY_CAP)).toBe(
      DailyCaps.UNLIMITED,
    );
    expect(reading.settings.get(InstanceConfigKeys.DRAFT_DEBOUNCE)).toBeNull();
  });

  it("never copies a second time, whatever the file says by then", async () => {
    const { log } = captureLogLines();
    await seedSettingValues(shared.handle, FILE_DEFAULTS, log);

    await seedSettingValues(
      shared.handle,
      { maxGenerationsPerDay: 5, debounceSeconds: 60 },
      log,
    );

    const reading = await createInstanceSettingsStore(shared.handle).read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get(InstanceConfigKeys.DAILY_CAP)).toBe(300);
  });

  it("logs the keys it copied once, and nothing on a later boot", async () => {
    const first = captureLogLines();
    const later = captureLogLines();

    await seedSettingValues(shared.handle, FILE_DEFAULTS, first.log);
    await seedSettingValues(shared.handle, FILE_DEFAULTS, later.log);

    const copied = first.lines().find((line) => line["level"] === "info");
    expect(copied?.["keys"]).toEqual([
      InstanceConfigKeys.DAILY_CAP,
      InstanceConfigKeys.DRAFT_DEBOUNCE,
    ]);
    expect(later.lines()).toEqual([]);
  });

  it("logs an error naming the key of a value that does not parse", async () => {
    await saveRawCap("a-secret-looking-word");
    const { log, lines } = captureLogLines();

    await seedSettingValues(shared.handle, FILE_DEFAULTS, log);

    const errors = lines().filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(InstanceConfigKeys.DAILY_CAP);
    expect(JSON.stringify(errors)).not.toContain("a-secret-looking-word");
  });

  it("copies another owner's values in the same first-boot write", async () => {
    const { log, lines } = captureLogLines();

    await seedSettingValues(shared.handle, FILE_DEFAULTS, log, OWNED_VALUES);

    const reading = await createInstanceSettingsStore(shared.handle).read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get("owned-shape")).toEqual({ mode: "plain" });
    expect(reading.settings.get("owned-knob")).toBeNull();
    const copied = lines().find((line) => line["level"] === "info");
    expect(copied?.["keys"]).toEqual([
      InstanceConfigKeys.DAILY_CAP,
      InstanceConfigKeys.DRAFT_DEBOUNCE,
      "owned-shape",
      "owned-knob",
    ]);
  });

  it("leaves another owner's stored value as it is on a later boot", async () => {
    const { log } = captureLogLines();
    await seedSettingValues(shared.handle, FILE_DEFAULTS, log, OWNED_VALUES);

    await seedSettingValues(shared.handle, FILE_DEFAULTS, log, {
      ...OWNED_VALUES,
      seeds: [["owned-shape", { mode: "edited-in-the-file" }]],
    });

    const reading = await createInstanceSettingsStore(shared.handle).read();
    expect(reading.revision).toBe(1n);
    expect(reading.settings.get("owned-shape")).toEqual({ mode: "plain" });
  });

  it("logs each key the other owner cannot read, never its value", async () => {
    const { log, lines } = captureLogLines();

    await seedSettingValues(shared.handle, FILE_DEFAULTS, log, {
      seeds: [["owned-shape", "a-secret-looking-word"]],
      listUnreadableKeys: (settings) =>
        typeof settings.get("owned-shape") === "string" ? ["owned-shape"] : [],
    });

    const errors = lines().filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe("owned-shape");
    expect(JSON.stringify(errors)).not.toContain("a-secret-looking-word");
  });
});
