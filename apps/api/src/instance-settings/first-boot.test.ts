// The api's first use of the Instance settings: the one copy of the moved
// keys out of the config file, the line for a key the file still sets, and
// the error for an instance that names nobody.
import {
  loadInstanceConfig,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import {
  GENERATOR_SETTING_KEY,
  listGeneratorSeeds,
} from "generators/generator-settings";
import {
  DEFAULT_LINK_FETCH,
  validateLinkFetchBlock,
} from "generators/link-fetch";
import { parseInstanceTriggerConditions } from "generators/trigger-conditions";
import {
  createInstanceSettingsStore,
  ENV_KEYS_READ_SETTING_KEY,
  SettingChangeKinds,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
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

/** The zero-config file with `raw` as its `triggerConditions` block. */
function makeTriggerFile(raw: unknown): LoadedInstanceConfig {
  const parsed = parseInstanceTriggerConditions(raw);
  if (!parsed.ok) {
    throw new Error("the test's trigger conditions failed to parse");
  }
  const file = makeFile();
  return {
    ...file,
    config: { ...file.config, triggerConditions: parsed.value },
  };
}

/** The zero-config file with `raw` as its `linkFetch` block. */
function makeLinkFetchFile(raw: unknown): LoadedInstanceConfig {
  const parsed = validateLinkFetchBlock(raw);
  if (!parsed.ok) {
    throw new Error("the test's link fetching failed to parse");
  }
  const file = makeFile();
  return { ...file, config: { ...file.config, linkFetch: parsed.value } };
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

  it("copies every generator key the file's block sets or leaves out", async () => {
    const file = makeFile();
    const opened = await openQuietly({
      ...file,
      config: {
        ...file.config,
        generator: {
          provider: "codex",
          model: "gpt-5.2",
          effort: "high",
          detailConcurrency: 3,
          timeouts: { hardMs: 600_000 },
        },
      },
    });

    const reading = await opened.settingValues.read();
    expect(reading.generator).toMatchObject({
      provider: "codex",
      model: "gpt-5.2",
      effort: "high",
      detailConcurrency: 3,
      hugeSpanRatio: undefined,
      timeouts: { hardMs: 600_000, inactivityMs: undefined },
    });
    const stored = await createInstanceSettingsStore(harness.handle).read();
    const seededKeys = listGeneratorSeeds(file.config.generator).map(
      ([key]) => key,
    );
    expect(seededKeys).toHaveLength(9);
    for (const key of seededKeys) {
      expect(stored.settings.has(key)).toBe(true);
    }
  });

  it("copies the generator's keys once, so a second boot moves no revision", async () => {
    const file = makeFile();
    await openQuietly(file);
    const store = createInstanceSettingsStore(harness.handle);
    const first = await store.read();
    const { logger, lines } = testLogging();

    const opened = await openInstanceSettings(
      harness.handle,
      {
        ...file,
        config: {
          ...file.config,
          generator: { provider: "openai", model: "gpt-5.2", effort: "low" },
        },
      },
      logger,
    );

    const second = await store.read();
    expect(second.revision).toBe(first.revision);
    expect(second.settings.get(GENERATOR_SETTING_KEY)).toEqual({
      provider: "anthropic",
    });
    expect((await opened.settingValues.read()).generator.provider).toBe(
      "anthropic",
    );
    const copies = lines().filter((line) =>
      String(line["msg"]).includes("copied from the config file"),
    );
    expect(copies).toEqual([]);
  });

  it("copies the file's trigger conditions once, in the file's shape", async () => {
    const file = makeTriggerFile({ readyForReview: "on", labels: ["ready"] });
    const opened = await openQuietly(file);

    await openQuietly(makeTriggerFile({ labels: ["later"] }));

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.TRIGGER_CONDITIONS)).toEqual({
      readyForReview: "on",
      labels: ["ready"],
    });
    const reading = await opened.settingValues.read();
    expect(reading.triggerConditions).toEqual(file.config.triggerConditions);
  });

  it("stores no trigger conditions when the file sets none", async () => {
    const opened = await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.TRIGGER_CONDITIONS)).toBe(
      null,
    );
    expect((await opened.settingValues.read()).triggerConditions).toBe(
      undefined,
    );
  });

  it("copies the file's link fetching once: two values and a row per host", async () => {
    const file = makeLinkFetchFile({
      mode: "allowlist",
      hosts: ["docs.example.com", "wiki.example.org"],
      maxTotalChars: 9000,
    });
    const opened = await openQuietly(file);

    await openQuietly(makeLinkFetchFile({ mode: "public" }));

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.LINK_FETCH_MODE)).toBe(
      "allowlist",
    );
    expect(stored.settings.get(InstanceConfigKeys.LINK_FETCH_MAX_CHARS)).toBe(
      9000,
    );
    expect(
      stored.entries
        .get(InstanceConfigKeys.LINK_FETCH_HOSTS)
        ?.map((entry) => entry.entryKey),
    ).toEqual(["docs.example.com", "wiki.example.org"]);
    expect((await opened.settingValues.read()).linkFetch).toEqual(
      file.config.linkFetch,
    );
  });

  it("copies the built-in link fetching when the file sets none", async () => {
    const opened = await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.LINK_FETCH_MODE)).toBe(
      "public",
    );
    expect(stored.entries.get(InstanceConfigKeys.LINK_FETCH_HOSTS)).toEqual([]);
    expect((await opened.settingValues.read()).linkFetch).toEqual(
      DEFAULT_LINK_FETCH,
    );
  });

  it("copies the file's Jira link hosts once", async () => {
    const file = makeFile();
    const withJira: LoadedInstanceConfig = {
      ...file,
      config: {
        ...file.config,
        contextSources: [
          {
            type: "jira",
            site: "acme.atlassian.net",
            linkHosts: ["jira.acme.com"],
          },
        ],
      },
    };
    const opened = await openQuietly(withJira);

    await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.JIRA_LINK_HOSTS)).toEqual([
      "jira.acme.com",
    ]);
    expect((await opened.settingValues.read()).jiraLinkHosts).toEqual([
      "jira.acme.com",
    ]);
  });

  it("copies no Jira link hosts when the file lists no Jira site", async () => {
    await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.JIRA_LINK_HOSTS)).toEqual([]);
  });

  it("copies the file's trackers once, siblingRepos left in the file", async () => {
    const file = makeFile();
    const github = { kind: "github", issuesRepo: "acme/tracker" } as const;
    const withTrackers: LoadedInstanceConfig = {
      ...file,
      config: { ...file.config, trackers: [github], siblingRepos: true },
    };
    const opened = await openQuietly(withTrackers);

    await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    const entries = stored.entries.get(InstanceConfigKeys.TRACKERS) ?? [];
    expect(entries.map(({ entryKey, value }) => ({ entryKey, value }))).toEqual(
      [{ entryKey: "github", value: github }],
    );
    expect((await opened.settingValues.read()).trackers).toEqual([github]);
  });

  it("copies the file's two retention windows once", async () => {
    const file = makeFile();
    await openQuietly({
      ...file,
      config: {
        ...file.config,
        retention: { pullRequestDays: 14, auditDays: 90 },
      },
    });

    await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.PULL_REQUEST_RETENTION)).toBe(
      14,
    );
    expect(stored.settings.get(InstanceConfigKeys.AUDIT_RETENTION)).toBe(90);
  });

  it("copies keep forever when the file sets no retention block", async () => {
    await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(
      stored.settings.get(InstanceConfigKeys.PULL_REQUEST_RETENTION),
    ).toBeNull();
    expect(stored.settings.get(InstanceConfigKeys.AUDIT_RETENTION)).toBeNull();
  });

  it("copies the file's attachment limits once, defaults for the rest", async () => {
    const file = makeFile();
    await openQuietly({
      ...file,
      policy: {
        ...file.policy,
        attachments: { quotaFiles: 4, mediaMaxMb: 250 },
      },
    });

    await openQuietly(makeFile());

    const stored = await createInstanceSettingsStore(harness.handle).read();
    expect(stored.settings.get(InstanceConfigKeys.ATTACHMENT_FILES)).toBe(4);
    expect(stored.settings.get(InstanceConfigKeys.ATTACHMENT_MEGABYTES)).toBe(
      30,
    );
    expect(stored.settings.get(InstanceConfigKeys.ATTACHMENT_WINDOW)).toBe(10);
    expect(stored.settings.get(InstanceConfigKeys.MEDIA_MAX_MEGABYTES)).toBe(
      250,
    );
  });

  it("copies the file's update check switch once", async () => {
    const file = makeFile();
    await openQuietly({
      ...file,
      policy: { ...file.policy, updateCheck: { enabled: false } },
    });

    const opened = await openQuietly(makeFile());

    expect((await opened.settingValues.read()).updateCheckEnabled).toBe(false);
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

  it("warns for a moved line, and for a provider or model that differs", async () => {
    const { logger, lines } = testLogging();
    const file = makeFile({
      operators: [583231n],
      fileKeys: [
        "generator",
        "generator.provider",
        "generator.model",
        "generator.command",
        "generator.effort",
        "generator.timeouts",
        "generator.timeouts.hardMs",
      ],
    });

    await openInstanceSettings(harness.handle, file, logger);

    const warnings = readMessages(lines, "warn");
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain(
      "generator.effort moved to Instance settings",
    );
    expect(warnings[1]).toContain(
      "generator.timeouts.hardMs moved to Instance settings",
    );
    const later = testLogging();
    const otherProvider: LoadedInstanceConfig = {
      ...file,
      config: {
        ...file.config,
        generator: { provider: "openai", model: "gpt-5" },
      },
    };

    await openInstanceSettings(harness.handle, otherProvider, later.logger);

    const laterWarnings = readMessages(later.lines, "warn");
    expect(laterWarnings).toHaveLength(4);
    expect(laterWarnings[2]).toContain("generator.provider names openai");
    expect(laterWarnings[3]).toContain("generator.model names another model");
  });

  it("names the apiKeyEnv line only once the worker read its type", async () => {
    const zero = makeFile({
      operators: [583231n],
      fileKeys: ["generator.provider", "generator.apiKeyEnv"],
    });
    const file: LoadedInstanceConfig = {
      ...zero,
      config: {
        ...zero.config,
        generator: { provider: "anthropic", apiKeyEnv: "MY_PROVIDER_KEY" },
      },
    };
    const before = testLogging();
    await openInstanceSettings(harness.handle, file, before.logger);
    const store = createInstanceSettingsStore(harness.handle);
    await store.save({
      change: {
        kind: SettingChangeKinds.ADD_ENTRY,
        listKey: ENV_KEYS_READ_SETTING_KEY,
        entryKey: "anthropic",
        value: null,
      },
      readRevision: (await store.read()).revision,
    });
    const after = testLogging();

    await openInstanceSettings(harness.handle, file, after.logger);

    expect(readMessages(before.lines, "warn")).toEqual([]);
    expect(readMessages(after.lines, "warn")).toEqual([
      expect.stringContaining(
        "generator.apiKeyEnv is no longer read: the worker reads the anthropic variables once and no anthropic Connection holds a secret",
      ),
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
