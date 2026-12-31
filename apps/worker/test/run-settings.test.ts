// The settings a run generates on: one reading from the real settings store,
// holding what the first boot copied from the config file, with the generator
// built once per generator block.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createGenerator,
  type ConfigError,
  type Generator,
  type GeneratorConfig,
} from "generators";
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import { DEFAULT_LINK_FETCH } from "generators/link-fetch";
import type { Logger } from "logging";
import {
  SettingChangeKinds,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type SettingValue,
} from "persistence";
import { setTestDailyCap, setTestSettingValue } from "persistence/testing";
import { InstanceConfigKeys } from "types/instance-config";
import { LinkFetchModes } from "types/link-fetch";
import { TicketTrackers } from "types/trackers";
import type { Result } from "types/utils";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type WorkerConfig } from "../src/config";
import { seedInstanceSettings } from "../src/first-boot";
import { createRateLimitGates } from "../src/rate-limit-gate";
import {
  createRunSettingsSource,
  isUnreadableGeneratorRowError,
  RunSettingsError,
  type RunSettingsSource,
} from "../src/run-settings";
import type { GeneratorBuilder } from "../src/run-settings/types";
import { serializeGeneratorConfig } from "../src/run-settings/utils";
import { captureLogger, stubConnectionSource } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const VALID_ENV = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  PUBLIC_BASE_URL: "https://brief.example",
};

const FULL_GENERATOR_BLOCK = `generator:
  provider: claude-code
  model: claude-sonnet-5-5
  command: /opt/bin/claude
  effort: high
  fullRegeneration: on-model-swap
  forceMultiCall: true
  revisionNarrative: false
  hugeSpanRatio: 0.4
  detailConcurrency: 3
  timeouts:
    hardMs: 900000
    inactivityMs: 120000
    killGraceMs: 5000
`;

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** What boot receives for a config file holding `contents`; empty is no file. */
function loadBootConfig(contents: string): WorkerConfig {
  const dir = mkdtempSync(join(tmpdir(), "worker-run-settings-"));
  tempDirs.push(dir);
  const path = join(dir, "mergebrief.config.yaml");
  writeFileSync(path, contents);
  const loaded = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
  if (!loaded.ok) {
    throw new Error(loaded.error.issues.join("; "));
  }
  return loaded.value;
}

/** A built generator that names which build it came from: a reading's generator is guarded anew, so it is told by its origin, never by identity. */
function stubBuiltGenerator(build: number): Generator {
  return {
    generate: () => Promise.reject(new Error("this test makes no model call")),
    origin: (effort) => ({
      provider: "stub",
      model: `stub-build-${build}`,
      effort,
    }),
  };
}

/** Which build a reading's generator came from, counted from zero. */
function readBuild(generator: Generator): string {
  return generator.origin("medium").model;
}

interface RecordingBuilder {
  readonly build: GeneratorBuilder;
  readonly configs: GeneratorConfig[];
}

/** A builder that records each config it is asked for and hands back a fresh stub. */
function recordBuilds(): RecordingBuilder {
  const configs: GeneratorConfig[] = [];
  return {
    configs,
    build: (config) => {
      const generator = stubBuiltGenerator(configs.length);
      configs.push(config);
      return Promise.resolve({ ok: true, value: generator });
    },
  };
}

const silent = captureLogger().logger;

/** The first boot of a worker whose config file holds `contents`: the copy into Instance settings. */
async function bootFirst(contents: string): Promise<WorkerConfig> {
  const boot = loadBootConfig(contents);
  await seedInstanceSettings(shared.handle, boot, silent);
  return boot;
}

function openSource(
  file: WorkerConfig,
  buildGenerator: GeneratorBuilder,
  log: Logger = silent,
): RunSettingsSource {
  const store = createInstanceSettingsStore(shared.handle);
  return createRunSettingsSource({
    reader: createInstanceSettingsReader(store),
    fileGenerator: file.generator,
    buildGenerator,
    connections: stubConnectionSource(),
    envSecrets: [],
    rateLimits: createRateLimitGates(log),
    log,
  });
}

/** One Instance settings save, which moves the revision by one. */
async function moveRevision(cap: number): Promise<void> {
  await setTestDailyCap(shared.handle, cap);
}

async function readStoredRevision(): Promise<bigint> {
  return createInstanceSettingsStore(shared.handle).readRevision();
}

describe("a run settings reading after the first boot's copy", () => {
  it("holds every generator value the first boot copied, field by field", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    const builder = recordBuilds();

    const reading = await openSource(boot, builder.build).read();

    expect(builder.configs).toEqual([
      {
        provider: "claude-code",
        model: "claude-sonnet-5-5",
        command: "/opt/bin/claude",
        timeouts: { hardMs: 900_000, inactivityMs: 120_000, killGraceMs: 5000 },
      },
    ]);
    expect(readBuild(reading.generator)).toBe("stub-build-0");
    expect(reading.effort).toBe("high");
    expect(reading.fullRegeneration).toBe("on-model-swap");
    expect(reading.forceMultiCall).toBe(true);
    expect(reading.revisionNarrative).toEqual({ enabled: false });
    expect(reading.hugeSpanRatio).toBe(0.4);
    expect(reading.detailConcurrency).toBe(3);
  });

  it("holds the built-in defaults for a file with no generator block", async () => {
    const boot = await bootFirst("");
    const builder = recordBuilds();

    const reading = await openSource(boot, builder.build).read();

    expect(builder.configs).toEqual([{ provider: "anthropic" }]);
    expect(reading.effort).toBeUndefined();
    expect(reading.fullRegeneration).toBe("never");
    expect(reading.forceMultiCall).toBe(false);
    expect(reading.revisionNarrative).toEqual({ enabled: true });
    expect(reading.hugeSpanRatio).toBe(0.65);
    expect(reading.detailConcurrency).toBe(8);
  });

  it("holds the zero-config provider and the defaults with no row stored", async () => {
    const builder = recordBuilds();
    const file = loadBootConfig(FULL_GENERATOR_BLOCK);

    const reading = await openSource(file, builder.build).read();

    expect(builder.configs).toEqual([{ provider: "anthropic" }]);
    expect(reading.effort).toBeUndefined();
    expect(reading.detailConcurrency).toBe(8);
  });

  it("keeps the first boot's values when the file is edited afterwards", async () => {
    await bootFirst(FULL_GENERATOR_BLOCK);
    const edited = await bootFirst(`generator:
  provider: claude-code
  model: claude-opus-5-5
  command: /opt/bin/claude
  effort: low
  fullRegeneration: always
  forceMultiCall: false
  revisionNarrative: true
  hugeSpanRatio: 0.9
  detailConcurrency: 1
  timeouts:
    hardMs: 1000
`);
    const builder = recordBuilds();

    const reading = await openSource(edited, builder.build).read();

    expect(builder.configs).toEqual([
      {
        provider: "claude-code",
        model: "claude-sonnet-5-5",
        command: "/opt/bin/claude",
        timeouts: { hardMs: 900_000, inactivityMs: 120_000, killGraceMs: 5000 },
      },
    ]);
    expect(reading.effort).toBe("high");
    expect(reading.fullRegeneration).toBe("on-model-swap");
    expect(reading.forceMultiCall).toBe(true);
    expect(reading.revisionNarrative).toEqual({ enabled: false });
    expect(reading.hugeSpanRatio).toBe(0.4);
    expect(reading.detailConcurrency).toBe(3);
  });

  it("takes a file-only key from a file that names the stored provider", async () => {
    await bootFirst(FULL_GENERATOR_BLOCK);
    const moved = loadBootConfig(
      "generator:\n  provider: claude-code\n  command: /usr/local/bin/claude\n",
    );
    const another = loadBootConfig(
      "generator:\n  provider: codex\n  command: /usr/local/bin/codex\n",
    );
    const builder = recordBuilds();

    await openSource(moved, builder.build).read();
    await openSource(another, builder.build).read();

    expect(builder.configs[0]).toMatchObject({
      provider: "claude-code",
      command: "/usr/local/bin/claude",
    });
    expect(builder.configs[1]).toEqual({
      provider: "claude-code",
      model: "claude-sonnet-5-5",
      timeouts: { hardMs: 900_000, inactivityMs: 120_000, killGraceMs: 5000 },
    });
  });

  it("stamps the stored provider and model through the real registry", async () => {
    const boot = await bootFirst(
      "generator:\n  provider: anthropic\n  model: claude-sonnet-5-5\n",
    );
    const env = { ANTHROPIC_API_KEY: "test-key-not-a-real-credential" };
    const buildGenerator: GeneratorBuilder = (config) =>
      createGenerator(config, { env, failureDir: tmpdir() });

    const reading = await openSource(boot, buildGenerator).read();

    expect(reading.generator.origin("high")).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      effort: "high",
    });
  });

  it("names the store's revision", async () => {
    await moveRevision(40);
    const stored = await readStoredRevision();
    const source = openSource(loadBootConfig(""), recordBuilds().build);

    const reading = await source.read();

    expect(reading.revision).toBe(stored);
  });
});

describe("a run settings source's generator", () => {
  it("is built once while the generator config stays the same", async () => {
    const builder = recordBuilds();
    const source = openSource(loadBootConfig(""), builder.build);

    const first = await source.read();
    await moveRevision(41);
    const second = await source.read();

    expect(second.revision).toBe(first.revision + 1n);
    expect(builder.configs).toHaveLength(1);
    expect(readBuild(second.generator)).toBe(readBuild(first.generator));
  });

  it("is built again when the stored model changes, earlier readings kept", async () => {
    const boot = await bootFirst(
      "generator:\n  provider: anthropic\n  model: claude-sonnet-5-5\n",
    );
    const env = { ANTHROPIC_API_KEY: "test-key-not-a-real-credential" };
    const builder = recordBuilds();
    const source = openSource(boot, async (config) => {
      await builder.build(config);
      return createGenerator(config, { env, failureDir: tmpdir() });
    });

    const inFlight = await source.read();
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "anthropic",
      model: "claude-opus-5-5",
    });
    const next = await source.read();

    expect(builder.configs).toEqual([
      { provider: "anthropic", model: "claude-sonnet-5-5" },
      { provider: "anthropic", model: "claude-opus-5-5" },
    ]);
    expect(next.generator).not.toBe(inFlight.generator);
    expect(next.generator.origin("high").model).toBe("claude-opus-5-5");
    expect(inFlight.generator.origin("high").model).toBe("claude-sonnet-5-5");
  });

  it("is kept when a knob changes, and the next reading holds the new value", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    const builder = recordBuilds();
    const source = openSource(boot, builder.build);

    const first = await source.read();
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.DETAIL_CONCURRENCY,
      5,
    );
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "claude-code",
      model: "claude-sonnet-5-5",
      effort: "low",
    });
    const second = await source.read();

    expect(first.detailConcurrency).toBe(3);
    expect(first.effort).toBe("high");
    expect(second.detailConcurrency).toBe(5);
    expect(second.effort).toBe("low");
    expect(builder.configs).toHaveLength(1);
    expect(readBuild(second.generator)).toBe(readBuild(first.generator));
  });

  it("is built once for readers that arrive together", async () => {
    const builder = recordBuilds();
    const source = openSource(loadBootConfig(""), builder.build);

    const readings = await Promise.all([source.read(), source.read()]);

    expect(builder.configs).toHaveLength(1);
    expect(readBuild(readings[0].generator)).toBe("stub-build-0");
    expect(readBuild(readings[1].generator)).toBe("stub-build-0");
  });

  it("throws the build's issues, and builds again on the next reading", async () => {
    const builder = recordBuilds();
    const refusals: Result<Generator, ConfigError>[] = [
      {
        ok: false,
        error: {
          code: "invalid",
          message: "invalid generator configuration",
          issues: ["apiKeyEnv: ANTHROPIC_API_KEY is not set"],
        },
      },
    ];
    const source = openSource(loadBootConfig(""), (config) => {
      const refusal = refusals.shift();
      return refusal === undefined
        ? builder.build(config)
        : Promise.resolve(refusal);
    });

    const refused = await source.read().catch((error: unknown) => error);
    const reading = await source.read();

    expect(refused).toBeInstanceOf(RunSettingsError);
    expect(refused).toMatchObject({
      issues: ["apiKeyEnv: ANTHROPIC_API_KEY is not set"],
      transient: false,
    });
    expect(readBuild(reading.generator)).toBe("stub-build-0");
  });

  it("marks a build a retry may clear as transient", async () => {
    const source = openSource(loadBootConfig(""), () =>
      Promise.resolve({
        ok: false,
        error: {
          code: "invalid",
          message: "invalid generator configuration",
          issues: ["preflight: the provider did not answer"],
          transient: true,
        },
      }),
    );

    const refused = await source.read().catch((error: unknown) => error);

    expect(refused).toMatchObject({ transient: true });
  });
});

describe("a reading's run model", () => {
  it("names the stored provider and model", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);

    const reading = await openSource(boot, recordBuilds().build).read();

    expect(reading.runModel).toEqual({
      provider: "claude-code",
      model: "claude-sonnet-5-5",
    });
  });

  it("names the provider alone when no model is stored", async () => {
    const boot = await bootFirst("");

    const reading = await openSource(boot, recordBuilds().build).read();

    expect(reading.runModel).toEqual({ provider: "anthropic" });
  });
});

describe("a reading pinned to a run model", () => {
  const PINNED = { provider: "claude-code", model: "claude-sonnet-5-5" };

  /** The Operator's saves after the first boot: another model, effort and detail concurrency. */
  async function saveLaterSettings(): Promise<void> {
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "claude-code",
      model: "claude-opus-5-5",
      effort: "low",
    });
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.DETAIL_CONCURRENCY,
      5,
    );
  }

  it("builds on the pinned model with every other value the newest", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await saveLaterSettings();
    const builder = recordBuilds();

    const reading = await openSource(boot, builder.build).read(PINNED);

    expect(builder.configs).toEqual([
      {
        provider: "claude-code",
        model: "claude-sonnet-5-5",
        command: "/opt/bin/claude",
        timeouts: { hardMs: 900_000, inactivityMs: 120_000, killGraceMs: 5000 },
      },
    ]);
    expect(reading.runModel).toEqual(PINNED);
    expect(reading.effort).toBe("low");
    expect(reading.detailConcurrency).toBe(5);
    expect(reading.revision).toBe(await readStoredRevision());
  });

  it("builds on the pinned provider when another one is stored", async () => {
    const boot = await bootFirst(
      "generator:\n  provider: anthropic\n  model: claude-opus-5-5\n",
    );
    const builder = recordBuilds();

    const reading = await openSource(boot, builder.build).read(PINNED);

    expect(builder.configs).toEqual([PINNED]);
    expect(reading.runModel).toEqual(PINNED);
  });

  it("builds on the adapter's default when the pin names no model", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    const builder = recordBuilds();
    const source = openSource(boot, builder.build);

    const reading = await source.read({ provider: "claude-code" });

    expect(builder.configs[0]).not.toHaveProperty("model");
    expect(reading.runModel).toEqual({ provider: "claude-code" });
  });

  it("leaves the next unpinned reading on the stored model", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await saveLaterSettings();
    const source = openSource(boot, recordBuilds().build);
    await source.read(PINNED);

    const next = await source.read();

    expect(next.runModel).toEqual({
      provider: "claude-code",
      model: "claude-opus-5-5",
    });
  });

  it("keeps the stored block's build for the readings after it", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await saveLaterSettings();
    const builder = recordBuilds();
    const source = openSource(boot, builder.build);
    const stored = await source.read();
    await source.read(PINNED);

    const next = await source.read();

    expect(builder.configs).toHaveLength(2);
    expect(readBuild(next.generator)).toBe(readBuild(stored.generator));
  });

  it("drops the older pinned build, not the stored block's still in use", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await saveLaterSettings();
    const builder = recordBuilds();
    const source = openSource(boot, builder.build);
    const stored = await source.read();
    await source.read(PINNED);
    await source.read();
    await source.read({ provider: "claude-code", model: "claude-haiku-5-5" });

    const next = await source.read();

    expect(builder.configs).toHaveLength(3);
    expect(readBuild(next.generator)).toBe(readBuild(stored.generator));
  });

  it("is not the process's current reading", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    const source = openSource(boot, recordBuilds().build);

    await source.read(PINNED);

    expect(source.current()).toBeUndefined();
  });

  it("refuses a provider this release does not know, for good", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    const builder = recordBuilds();
    const source = openSource(boot, builder.build);

    const refusal: unknown = await source
      .read({ provider: "retired-provider", model: "any" })
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(RunSettingsError);
    expect(refusal).toMatchObject({ transient: false });
    expect(builder.configs).toEqual([]);
    expect(isUnreadableGeneratorRowError(refusal)).toBe(false);
  });
});

describe("a stored generator value the worker cannot use", () => {
  it("reads as not set, logged by key once per reading, never by value", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.HUGE_SPAN_RATIO,
      "a-secret-looking-word",
    );
    const captured = captureLogger();
    const source = openSource(boot, recordBuilds().build, captured.logger);

    const reading = await source.read();
    await source.read();

    expect(reading.hugeSpanRatio).toBe(0.65);
    expect(reading.defaultRatio).toBeUndefined();
    expect(reading.detailConcurrency).toBe(3);
    const errors = captured
      .readLines()
      .filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(InstanceConfigKeys.HUGE_SPAN_RATIO);
    expect(JSON.stringify(errors)).not.toContain("a-secret-looking-word");
  });

  it("is logged again by the reading a later save moves to", async () => {
    const boot = await bootFirst("");
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.KILL_GRACE,
      "soon",
    );
    const captured = captureLogger();
    const source = openSource(boot, recordBuilds().build, captured.logger);

    await source.read();
    await moveRevision(12);
    await source.read();

    const errors = captured
      .readLines()
      .filter((line) => line["level"] === "error");
    expect(errors.map((line) => line["key"])).toEqual([
      InstanceConfigKeys.KILL_GRACE,
      InstanceConfigKeys.KILL_GRACE,
    ]);
  });

  it("refuses a generator row that does not parse, naming the setting", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "claude-code",
      apiKeyEnv: "NOT_A_STORED_FIELD",
    });
    const captured = captureLogger();
    const builder = recordBuilds();

    const refused = await openSource(boot, builder.build, captured.logger)
      .read()
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(RunSettingsError);
    expect(refused).toMatchObject({ transient: false });
    expect(refused).toHaveProperty(
      "issues.0",
      expect.stringMatching(/^generator: /),
    );
    expect(isUnreadableGeneratorRowError(refused)).toBe(true);
    expect(builder.configs).toEqual([]);
    const errors = captured
      .readLines()
      .filter((line) => line["level"] === "error");
    expect(errors.map((line) => line["key"])).toEqual([GENERATOR_SETTING_KEY]);
  });

  it("refuses a pinned claim on a generator row that does not parse", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "claude-code",
      apiKeyEnv: "NOT_A_STORED_FIELD",
    });
    const builder = recordBuilds();

    const refused = await openSource(boot, builder.build)
      .read({ provider: "claude-code", model: "claude-opus-5-5" })
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(RunSettingsError);
    expect(refused).toMatchObject({ transient: false });
    expect(builder.configs).toEqual([]);
  });

  it("reads the zero-config provider while no generator row is stored", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await shared.raw(
      `delete from instance_setting where key = '${GENERATOR_SETTING_KEY}'`,
    );
    const builder = recordBuilds();

    await openSource(boot, builder.build).read();

    expect(builder.configs).toEqual([{ provider: "anthropic" }]);
  });

  it("refuses a stored provider that needs a model with none stored", async () => {
    const boot = await bootFirst("");
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "openai",
    });
    const builder = recordBuilds();
    const source = openSource(boot, builder.build);

    const refused = await source.read().catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(RunSettingsError);
    expect(refused).toMatchObject({ transient: false });
    expect(refused).toHaveProperty(
      "issues.0",
      expect.stringMatching(/^model: /),
    );
    expect(builder.configs).toEqual([]);
  });

  it("reads again once the stored value is saved right", async () => {
    const boot = await bootFirst("");
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "openai",
    });
    const builder = recordBuilds();
    const source = openSource(boot, builder.build);
    await source.read().catch((error: unknown) => error);

    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "openai",
      model: "gpt-5.2",
    });
    const reading = await source.read();

    expect(builder.configs).toEqual([{ provider: "openai", model: "gpt-5.2" }]);
    expect(readBuild(reading.generator)).toBe("stub-build-0");
  });
});

describe("a reading's link fetching", () => {
  const ALLOWLIST_FILE = [
    "linkFetch:",
    "  mode: allowlist",
    "  hosts: [docs.example.com, wiki.example.org]",
    "  maxTotalChars: 9000",
  ].join("\n");

  it("holds what the first boot copied, hosts included", async () => {
    const boot = await bootFirst(ALLOWLIST_FILE);

    const reading = await openSource(boot, recordBuilds().build).read();

    expect(reading.linkFetch).toEqual({
      mode: LinkFetchModes.ALLOWLIST,
      hosts: ["docs.example.com", "wiki.example.org"],
      maxTotalChars: 9000,
    });
  });

  it("keeps the first boot's copy when the file is edited afterwards", async () => {
    await bootFirst(ALLOWLIST_FILE);
    const edited = await bootFirst("linkFetch:\n  mode: public\n");

    const reading = await openSource(edited, recordBuilds().build).read();

    expect(reading.linkFetch.mode).toBe(LinkFetchModes.ALLOWLIST);
  });

  it("fetches nothing with no row stored, whatever the file says", async () => {
    const file = loadBootConfig(ALLOWLIST_FILE);

    const reading = await openSource(file, recordBuilds().build).read();

    expect(reading.linkFetch).toEqual({
      mode: LinkFetchModes.OFF,
      hosts: [],
      maxTotalChars: DEFAULT_LINK_FETCH.maxTotalChars,
    });
  });

  it("follows a save to the next reading", async () => {
    const boot = await bootFirst("");
    const source = openSource(boot, recordBuilds().build);
    await source.read();

    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.LINK_FETCH_MODE,
      "off",
    );

    expect((await source.read()).linkFetch.mode).toBe(LinkFetchModes.OFF);
  });

  it("reads an unparseable stored value as off, logging its key per reading", async () => {
    const boot = await bootFirst("");
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
      "a-secret-looking-word",
    );
    const captured = captureLogger();
    const source = openSource(boot, recordBuilds().build, captured.logger);

    const reading = await source.read();
    await source.read();

    expect(reading.linkFetch).toEqual({
      mode: LinkFetchModes.OFF,
      hosts: [],
      maxTotalChars: DEFAULT_LINK_FETCH.maxTotalChars,
    });
    const errors = captured
      .readLines()
      .filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(InstanceConfigKeys.LINK_FETCH_MAX_CHARS);
    expect(JSON.stringify(captured.readLines())).not.toContain(
      "a-secret-looking-word",
    );
  });

  it("holds the newest link fetching on a reading pinned to a run model", async () => {
    const boot = await bootFirst(FULL_GENERATOR_BLOCK);
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.LINK_FETCH_MODE,
      "off",
    );

    const pinned = await openSource(boot, recordBuilds().build).read({
      provider: "claude-code",
      model: "claude-opus-5-5",
    });

    expect(pinned.linkFetch.mode).toBe(LinkFetchModes.OFF);
  });
});

describe("a reading's trackers", () => {
  const DATABASE_ID = "b".repeat(32);
  const TRACKERS_FILE = [
    "trackers:",
    "  - kind: notion",
    "    keyPrefix: ACME",
    `    databaseId: ${DATABASE_ID}`,
    "  - kind: github",
    "    issuesRepo: acme/tracker",
    "    siblingRepos: true",
  ].join("\n");
  const NOTION = {
    kind: TicketTrackers.NOTION,
    keyPrefix: "ACME",
    databaseId: DATABASE_ID,
  };
  const GITHUB = { kind: TicketTrackers.GITHUB, issuesRepo: "acme/tracker" };

  async function addStoredEntry(entryKey: string, value: SettingValue) {
    const store = createInstanceSettingsStore(shared.handle);
    const saved = await store.save({
      change: {
        kind: SettingChangeKinds.ADD_ENTRY,
        listKey: InstanceConfigKeys.TRACKERS,
        entryKey,
        value,
      },
      readRevision: await store.readRevision(),
    });
    if (!saved.ok || saved.value.entryId === undefined) {
      throw new Error("the test entry was not stored");
    }
    return saved.value.entryId;
  }

  it("holds what the first boot copied, siblingRepos left in the file", async () => {
    const boot = await bootFirst(TRACKERS_FILE);

    const reading = await openSource(boot, recordBuilds().build).read();

    expect(reading.trackers).toEqual([NOTION, GITHUB]);
  });

  it("keeps the first boot's copy when the file is edited afterwards", async () => {
    await bootFirst(TRACKERS_FILE);
    const edited = await bootFirst(
      "trackers:\n  - kind: jira\n    projectKeys: [OPS]\n",
    );

    const reading = await openSource(edited, recordBuilds().build).read();

    expect(reading.trackers).toEqual([NOTION, GITHUB]);
  });

  it("reads none with no row stored, whatever the file says", async () => {
    const file = loadBootConfig(TRACKERS_FILE);

    const reading = await openSource(file, recordBuilds().build).read();

    expect(reading.trackers).toEqual([]);
  });

  it("follows a save to the next reading", async () => {
    const boot = await bootFirst("");
    const source = openSource(boot, recordBuilds().build);
    await source.read();

    await addStoredEntry("jira", { kind: "jira", projectKeys: ["OPS"] });

    expect((await source.read()).trackers).toEqual([
      { kind: TicketTrackers.JIRA, projectKeys: ["OPS"] },
    ]);
  });

  it("skips an entry that does not parse and logs its key and id, no value", async () => {
    const boot = await bootFirst(TRACKERS_FILE);
    const brokenId = await addStoredEntry("notion:LEAK", {
      kind: "notion",
      keyPrefix: "LEAK",
      databaseId: "a-secret-looking-board",
    });
    const captured = captureLogger();
    const source = openSource(boot, recordBuilds().build, captured.logger);

    const reading = await source.read();
    await source.read();

    expect(reading.trackers).toEqual([NOTION, GITHUB]);
    const errors = captured
      .readLines()
      .filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      key: InstanceConfigKeys.TRACKERS,
      entryId: String(brokenId),
    });
    expect(JSON.stringify(captured.readLines())).not.toContain(
      "a-secret-looking-board",
    );
  });
});

describe("a generator block's cache key", () => {
  it("is the same whatever order the block's keys were written in", () => {
    const written = serializeGeneratorConfig({
      provider: "claude-code",
      model: "claude-sonnet-5-5",
      timeouts: { hardMs: 900_000, inactivityMs: 120_000 },
    });
    const reordered = serializeGeneratorConfig({
      timeouts: { inactivityMs: 120_000, hardMs: 900_000 },
      model: "claude-sonnet-5-5",
      provider: "claude-code",
    });

    expect(reordered).toBe(written);
  });

  it("differs for a block with another value", () => {
    const sonnet = serializeGeneratorConfig({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
    });
    const opus = serializeGeneratorConfig({
      provider: "anthropic",
      model: "claude-opus-5-5",
    });

    expect(opus).not.toBe(sonnet);
  });
});

describe("the process's current run settings", () => {
  it("is the last reading taken", async () => {
    const source = openSource(loadBootConfig(""), recordBuilds().build);

    const reading = await source.read();

    expect(source.current()).toBe(reading);
  });

  it("is nothing before any reading", () => {
    const source = openSource(loadBootConfig(""), recordBuilds().build);

    expect(source.current()).toBeUndefined();
  });
});
