// The settings a run generates on: one reading from the real settings store,
// equal to what the config file handed boot, with the generator built once
// per generator config.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createGenerator,
  type ConfigError,
  type Generator,
  type GeneratorConfig,
} from "generators";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
} from "persistence";
import { setTestDailyCap } from "persistence/testing";
import type { Mutable, Result } from "types/utils";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type WorkerConfig } from "../src/config";
import {
  createRunSettingsSource,
  RunSettingsError,
  type RunSettingsSource,
} from "../src/run-settings";
import type {
  GeneratorBuilder,
  RunSettingsSourceOptions,
} from "../src/run-settings/types";
import { serializeGeneratorConfig } from "../src/run-settings/utils";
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

function stubBuiltGenerator(): Generator {
  return {
    generate: () => Promise.reject(new Error("this test makes no model call")),
    origin: (effort) => ({ provider: "stub", model: "stub-model", effort }),
  };
}

interface RecordingBuilder {
  readonly build: GeneratorBuilder;
  readonly configs: GeneratorConfig[];
  readonly generators: Generator[];
}

/** A builder that records each config it is asked for and hands back a fresh stub. */
function recordBuilds(): RecordingBuilder {
  const configs: GeneratorConfig[] = [];
  const generators: Generator[] = [];
  return {
    configs,
    generators,
    build: (config) => {
      configs.push(config);
      const generator = stubBuiltGenerator();
      generators.push(generator);
      return Promise.resolve({ ok: true, value: generator });
    },
  };
}

function openSource(
  file: WorkerConfig,
  buildGenerator: GeneratorBuilder,
  prebuilt?: Generator,
): RunSettingsSource {
  const store = createInstanceSettingsStore(shared.handle);
  const options: Mutable<RunSettingsSourceOptions> = {
    reader: createInstanceSettingsReader(store),
    file,
    buildGenerator,
  };
  if (prebuilt !== undefined) {
    options.prebuilt = { config: file.generator, generator: prebuilt };
  }
  return createRunSettingsSource(options);
}

/** One Instance settings save, which moves the revision by one. */
async function moveRevision(cap: number): Promise<void> {
  await setTestDailyCap(shared.handle, cap);
}

async function readStoredRevision(): Promise<bigint> {
  return createInstanceSettingsStore(shared.handle).readRevision();
}

describe("a run settings reading against the config boot received", () => {
  it("holds every generator value the file sets, field by field", async () => {
    const boot = loadBootConfig(FULL_GENERATOR_BLOCK);
    const builder = recordBuilds();

    const reading = await openSource(boot, builder.build).read();

    expect(builder.configs).toEqual([
      {
        provider: "claude-code",
        model: "claude-sonnet-5-5",
        command: "/opt/bin/claude",
        effort: "high",
        fullRegeneration: "on-model-swap",
        forceMultiCall: true,
        revisionNarrative: false,
        hugeSpanRatio: 0.4,
        detailConcurrency: 3,
        timeouts: { hardMs: 900_000, inactivityMs: 120_000, killGraceMs: 5000 },
      },
    ]);
    expect(builder.configs[0]).toEqual(boot.generator);
    expect(reading.generator).toBe(builder.generators[0]);
    expect(reading.effort).toBe("high");
    expect(reading.fullRegeneration).toBe("on-model-swap");
    expect(reading.forceMultiCall).toBe(true);
    expect(reading.revisionNarrative).toEqual({ enabled: false });
    expect(reading.hugeSpanRatio).toBe(0.4);
    expect(reading.detailConcurrency).toBe(3);
    expect(reading.forceMultiCall).toBe(boot.forceMultiCall);
    expect(reading.revisionNarrative).toEqual(boot.revisionNarrative);
    expect(reading.hugeSpanRatio).toBe(boot.hugeSpanRatio);
    expect(reading.detailConcurrency).toBe(boot.detailConcurrency);
  });

  it("holds the built-in defaults for a file with no generator block", async () => {
    const boot = loadBootConfig("");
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

  it("stamps the file's provider and model through the real registry", async () => {
    const boot = loadBootConfig(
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
    expect(second.generator).toBe(first.generator);
  });

  it("is the one boot built for the file's block, with no second build", async () => {
    const builder = recordBuilds();
    const prebuilt = stubBuiltGenerator();
    const source = openSource(loadBootConfig(""), builder.build, prebuilt);

    const reading = await source.read();

    expect(reading.generator).toBe(prebuilt);
    expect(builder.configs).toHaveLength(0);
  });

  it("is built once for readers that arrive together", async () => {
    const builder = recordBuilds();
    const source = openSource(loadBootConfig(""), builder.build);

    const readings = await Promise.all([source.read(), source.read()]);

    expect(builder.configs).toHaveLength(1);
    expect(readings[0].generator).toBe(readings[1].generator);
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
    expect(reading.generator).toBe(builder.generators[0]);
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

  it("throws before any reading", () => {
    const source = openSource(loadBootConfig(""), recordBuilds().build);

    expect(() => source.current()).toThrow(/before the first reading/);
  });
});
