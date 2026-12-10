// The daily cap, the draft wait and the generator's values read from the
// Instance settings before each use, so a save reaches the next read with no
// restart.
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  SettingChangeKinds,
  type InstanceSettingsStore,
  type SettingValue,
} from "persistence";
import { Efforts, Providers } from "types/generator-config";
import { InstanceConfigKeys } from "types/instance-config";
import { DailyCaps } from "types/instance-settings";
import { LinkFetchModes } from "types/link-fetch";
import { describe, expect, it } from "vitest";
import { testLogging } from "../../test/logging";
import { registerSharedPglite } from "../../test/shared-pglite";
import { createSettingsSettingValues } from "./setting-values";

const harness = registerSharedPglite();

async function saveValue(
  store: InstanceSettingsStore,
  key: string,
  value: SettingValue,
): Promise<void> {
  const saved = await store.save({
    change: { kind: SettingChangeKinds.SET_VALUE, key, value },
    readRevision: await store.readRevision(),
  });
  if (!saved.ok) {
    throw new Error("fixture value was not saved");
  }
}

describe("createSettingsSettingValues", () => {
  it("reads the built-in defaults on an instance with no settings", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );

    expect(await source.read()).toMatchObject({
      dailyCap: DailyCaps.DEFAULT,
      draftDebounceSeconds: null,
      revision: await store.readRevision(),
    });
  });

  it("reads a value saved after its last read", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );
    await source.read();

    await saveValue(store, InstanceConfigKeys.DAILY_CAP, 12);
    await saveValue(store, InstanceConfigKeys.DRAFT_DEBOUNCE, 45);

    expect(await source.read()).toMatchObject({
      dailyCap: 12,
      draftDebounceSeconds: 45,
      revision: await store.readRevision(),
    });
  });

  it("reads the default provider alone for a generator with no settings", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );

    const { generator } = await source.read();

    expect(generator.provider).toBe(Providers.ANTHROPIC);
    expect(generator.model).toBeUndefined();
    expect(generator.effort).toBeUndefined();
    expect(generator.detailConcurrency).toBeUndefined();
  });

  it("reads the generator's values saved after its last read", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );
    await source.read();

    await saveValue(store, GENERATOR_SETTING_KEY, {
      provider: Providers.OPENAI,
      model: "gpt-test",
      effort: Efforts.HIGH,
    });
    await saveValue(store, InstanceConfigKeys.DETAIL_CONCURRENCY, 3);
    const { generator } = await source.read();

    expect(generator.provider).toBe(Providers.OPENAI);
    expect(generator.model).toBe("gpt-test");
    expect(generator.effort).toBe(Efforts.HIGH);
    expect(generator.detailConcurrency).toBe(3);
  });

  it("logs an unreadable generator key once per reading, never the value", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await saveValue(
      store,
      InstanceConfigKeys.DETAIL_CONCURRENCY,
      "a-secret-word",
    );
    const { logger, lines } = testLogging();
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      logger,
    );

    const first = await source.read();
    await source.read();

    expect(first.generator.detailConcurrency).toBeUndefined();
    const errors = lines().filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(InstanceConfigKeys.DETAIL_CONCURRENCY);
    expect(JSON.stringify(lines())).not.toContain("a-secret-word");
  });

  it("answers the revision its values were read at", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );
    const before = await source.read();

    await saveValue(store, InstanceConfigKeys.DAILY_CAP, 12);
    const after = await source.read();

    expect(after.revision).toBeGreaterThan(before.revision);
    expect(after.revision).toBe(await store.readRevision());
  });

  it("logs an unreadable value's key once per reading, never the value", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await saveValue(store, InstanceConfigKeys.DAILY_CAP, "a-secret-word");
    const { logger, lines } = testLogging();
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      logger,
    );

    const first = await source.read();
    await source.read();

    expect(first.dailyCap).toBe(DailyCaps.DEFAULT);
    const errors = lines().filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(InstanceConfigKeys.DAILY_CAP);
    expect(JSON.stringify(lines())).not.toContain("a-secret-word");
  });

  it("reads stored link fetching with each host the list holds", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const saved = await store.saveChanges({
      changes: [
        {
          kind: SettingChangeKinds.SET_VALUE,
          key: InstanceConfigKeys.LINK_FETCH_MODE,
          value: "allowlist",
        },
        {
          kind: SettingChangeKinds.ADD_ENTRY,
          listKey: InstanceConfigKeys.LINK_FETCH_HOSTS,
          entryKey: "docs.example.com",
          value: null,
        },
      ],
      readRevision: await store.readRevision(),
    });
    expect(saved.ok).toBe(true);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );

    expect((await source.read()).linkFetch).toEqual({
      mode: LinkFetchModes.ALLOWLIST,
      hosts: ["docs.example.com"],
      maxTotalChars: 40_000,
    });
  });

  it("reads an unparseable stored link fetching mode as off, logging its key", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await saveValue(store, InstanceConfigKeys.LINK_FETCH_MODE, "a-secret-word");
    const { logger, lines } = testLogging();
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      logger,
    );

    const first = await source.read();
    await source.read();

    expect(first.linkFetch.mode).toBe(LinkFetchModes.OFF);
    const errors = lines().filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(InstanceConfigKeys.LINK_FETCH_MODE);
    expect(JSON.stringify(lines())).not.toContain("a-secret-word");
  });
});
