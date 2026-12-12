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

  it("logs a generator row that does not parse as refusing every run", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await saveValue(store, GENERATOR_SETTING_KEY, {
      provider: Providers.ANTHROPIC,
      apiKeyEnv: "NOT_A_STORED_FIELD",
    });
    const { logger, lines } = testLogging();
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      logger,
    );

    const reading = await source.read();

    expect(reading.isGeneratorUnreadable).toBe(true);
    const errors = lines().filter((line) => line["level"] === "error");
    expect(errors).toEqual([
      expect.objectContaining({
        key: GENERATOR_SETTING_KEY,
        msg: expect.stringContaining("the worker refuses every run"),
      }),
    ]);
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

  it("reads the defaults of the attachment, retention and update check rows", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );

    expect(await source.read()).toMatchObject({
      attachmentLimits: {
        quotaFiles: 10,
        quotaMb: 30,
        quotaWindowMinutes: 10,
        mediaMaxMb: 100,
      },
      retention: { pullRequestDays: null, auditDays: null },
      updateCheckEnabled: true,
    });
  });

  it.each([
    [InstanceConfigKeys.ATTACHMENT_FILES, "a-secret-word"],
    [InstanceConfigKeys.ATTACHMENT_FILES, 0],
    [InstanceConfigKeys.ATTACHMENT_MEGABYTES, 9],
    [InstanceConfigKeys.ATTACHMENT_WINDOW, 2.5],
    [InstanceConfigKeys.MEDIA_MAX_MEGABYTES, -1],
  ])(
    "reads a broken attachment limit %s as its default, naming the key",
    async (key, value) => {
      const store = createInstanceSettingsStore(harness.handle);
      await saveValue(store, key, value);
      const { logger, lines } = testLogging();
      const source = createSettingsSettingValues(
        createInstanceSettingsReader(store),
        logger,
      );

      const read = await source.read();
      await source.read();

      expect(read.attachmentLimits).toEqual({
        quotaFiles: 10,
        quotaMb: 30,
        quotaWindowMinutes: 10,
        mediaMaxMb: 100,
      });
      const errors = lines().filter((line) => line["level"] === "error");
      expect(errors).toHaveLength(1);
      expect(errors[0]?.["key"]).toBe(key);
      expect(JSON.stringify(lines())).not.toContain("a-secret-word");
    },
  );

  it.each([
    [InstanceConfigKeys.AUDIT_RETENTION, 29],
    [InstanceConfigKeys.AUDIT_RETENTION, "a-secret-word"],
    [InstanceConfigKeys.PULL_REQUEST_RETENTION, 0],
  ])(
    "reads an unparseable retention window %s as forever, logging its key",
    async (key, value) => {
      const store = createInstanceSettingsStore(harness.handle);
      await saveValue(store, key, value);
      const { logger, lines } = testLogging();
      const source = createSettingsSettingValues(
        createInstanceSettingsReader(store),
        logger,
      );

      const read = await source.read();

      expect(read.retention).toEqual({
        pullRequestDays: null,
        auditDays: null,
      });
      const errors = lines().filter((line) => line["level"] === "error");
      expect(errors).toHaveLength(1);
      expect(errors[0]?.["key"]).toBe(key);
      expect(JSON.stringify(lines())).not.toContain("a-secret-word");
    },
  );

  it("reads an unparseable update check switch as on, logging its key", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await saveValue(store, InstanceConfigKeys.UPDATE_CHECK, "a-secret-word");
    const { logger, lines } = testLogging();
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      logger,
    );

    const read = await source.read();

    expect(read.updateCheckEnabled).toBe(true);
    const errors = lines().filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(InstanceConfigKeys.UPDATE_CHECK);
    expect(JSON.stringify(lines())).not.toContain("a-secret-word");
  });

  it("reads stored attachment limits, retention and the update check", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await saveValue(store, InstanceConfigKeys.ATTACHMENT_FILES, 3);
    await saveValue(store, InstanceConfigKeys.ATTACHMENT_MEGABYTES, 50);
    await saveValue(store, InstanceConfigKeys.PULL_REQUEST_RETENTION, 7);
    await saveValue(store, InstanceConfigKeys.AUDIT_RETENTION, 30);
    await saveValue(store, InstanceConfigKeys.UPDATE_CHECK, false);
    const source = createSettingsSettingValues(
      createInstanceSettingsReader(store),
      testLogging().logger,
    );

    expect(await source.read()).toMatchObject({
      attachmentLimits: { quotaFiles: 3, quotaMb: 50 },
      retention: { pullRequestDays: 7, auditDays: 30 },
      updateCheckEnabled: false,
    });
  });
});
