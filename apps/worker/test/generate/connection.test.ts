// A run and the provider's Connection: the run generates on the Connection's
// key, ends failed for good when no Connection holds one, and a key the
// provider refuses marks its Connection failing.
import { randomBytes } from "node:crypto";
import {
  GeneratorError,
  GeneratorErrorKinds,
  type GeneratorConfig,
  type HandedApiKey,
} from "generators";
import { DEFAULT_LINK_FETCH } from "generators/link-fetch";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createGenerationProjection,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type ConnectionSummary,
} from "persistence";
import { seedConnection } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { GenerationFailureCodes, GenerationStatuses } from "types/generations";
import { describe, expect, it } from "vitest";
import {
  captureLogger,
  ctx,
  harness,
  HEAD_1,
  makeTarget,
  makeTask,
  setUpHarness,
  stubGenerator,
  trigger,
  type StubGenerator,
} from "./helpers";
import { createConnectionSource } from "../../src/connections";
import { seedInstanceSettings } from "../../src/first-boot";
import { createRateLimitGates } from "../../src/rate-limit-gate";
import { createRunSettingsSource } from "../../src/run-settings";
import type { RunSettingsSource } from "../../src/run-settings/types";

setUpHarness();

const KEY_REF = "SETTINGS_KEY_V1";
const KEYS = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});
const CONNECTION_KEY = "sk-ant-api03-connection-key-0123456789ab";
const ANTHROPIC_FILE: GeneratorConfig = { provider: "anthropic" };

function seedLiveConnection(): Promise<ConnectionSummary> {
  return seedConnection(harness.handle, {
    type: ConnectionTypes.ANTHROPIC,
    state: ConnectionStates.ACTIVE,
    secret: CONNECTION_KEY,
    host: "https://api.anthropic.com",
    keyProvider: KEYS,
    keyRef: KEY_REF,
  });
}

interface StoredSource {
  readonly runSettings: RunSettingsSource;
  /** The key each generator was built on, oldest first. */
  readonly handedKeys: (HandedApiKey | undefined)[];
  /** Every generator built, oldest first. */
  readonly generators: StubGenerator[];
  readonly log: ReturnType<typeof captureLogger>;
}

/** The real source over the harness's settings and Connection stores, after the first boot of `file`. */
async function openStoredSource(
  file: GeneratorConfig = ANTHROPIC_FILE,
  prepare: (generator: StubGenerator) => void = () => undefined,
): Promise<StoredSource> {
  const log = captureLogger();
  await seedInstanceSettings(
    harness.handle,
    {
      fileSettingValues: { maxGenerationsPerDay: null, debounceSeconds: null },
      generator: file,
      linkFetch: DEFAULT_LINK_FETCH,
    },
    log.logger,
  );
  const handedKeys: (HandedApiKey | undefined)[] = [];
  const generators: StubGenerator[] = [];
  const runSettings = createRunSettingsSource({
    reader: createInstanceSettingsReader(
      createInstanceSettingsStore(harness.handle),
    ),
    fileGenerator: file,
    buildGenerator: (_config, apiKey) => {
      const generator = stubGenerator();
      prepare(generator);
      handedKeys.push(apiKey);
      generators.push(generator);
      return Promise.resolve({ ok: true, value: generator });
    },
    connections: createConnectionSource({
      store: createConnectionStore(harness.handle),
      keyProvider: KEYS,
      fileGenerator: file,
      log: log.logger,
    }),
    envSecrets: [],
    rateLimits: createRateLimitGates(log.logger),
    log: log.logger,
  });
  return { runSettings, handedKeys, generators, log };
}

async function readRow(pr: Parameters<typeof makeTarget>[0]) {
  const projection = createGenerationProjection(harness.handle, ctx);
  return projection.get(makeTarget(pr, HEAD_1));
}

describe("a run on an API provider", () => {
  it("generates on the key its Connection holds", async () => {
    await seedLiveConnection();
    const stored = await openStoredSource();
    const { pr, payload } = await trigger(HEAD_1);

    await makeTask({ runSettings: stored.runSettings })(payload);

    expect((await readRow(pr))?.status).toBe(GenerationStatuses.SUCCEEDED);
    expect(stored.handedKeys.map((key) => key?.value)).toEqual([
      CONNECTION_KEY,
    ]);
    expect(stored.generators[0]?.calls).toEqual(["brief"]);
  });

  it("ends failed for good, naming the Connection, when none holds a key", async () => {
    const stored = await openStoredSource();
    const { pr, payload } = await trigger(HEAD_1);
    const task = makeTask({
      runSettings: stored.runSettings,
      log: stored.log.logger,
    });

    await expect(task(payload)).resolves.toBeUndefined();

    const row = await readRow(pr);
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.GENERATION_CONFIG);
    expect(row?.errorParams).toEqual({
      detail: expect.stringContaining("the anthropic Connection"),
    });
    expect(JSON.stringify(row?.errorParams)).not.toMatch(/API_KEY|apiKeyEnv/);
    expect(stored.generators).toEqual([]);
    const fail = stored.log
      .readLines()
      .find((line) => line["evt"] === "job.fail");
    expect(fail?.["permanent"]).toBe(true);
  });

  it("generates the next run once the Connection is saved", async () => {
    const stored = await openStoredSource();
    const { pr, payload } = await trigger(HEAD_1);
    const task = makeTask({ runSettings: stored.runSettings });
    await task(payload);
    await seedLiveConnection();

    await task(payload);

    expect((await readRow(pr))?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("ends provider-auth and marks the Connection failing on a refused key", async () => {
    const live = await seedLiveConnection();
    const stored = await openStoredSource(ANTHROPIC_FILE, (generator) => {
      generator.failNextWith = new GeneratorError(
        GeneratorErrorKinds.AUTH,
        "401 authentication_error: invalid x-api-key",
      );
    });
    const { pr, payload } = await trigger(HEAD_1);
    const task = makeTask({
      runSettings: stored.runSettings,
      log: stored.log.logger,
    });

    await expect(task(payload)).resolves.toBeUndefined();

    const row = await readRow(pr);
    expect(row?.status).toBe(GenerationStatuses.FAILED);
    expect(row?.errorCode).toBe(GenerationFailureCodes.PROVIDER_AUTH);
    expect(await createConnectionStore(harness.handle).list()).toEqual([
      expect.objectContaining({
        id: live.id,
        state: ConnectionStates.FAILING,
      }),
    ]);
    expect(JSON.stringify(stored.log.readLines())).not.toContain(
      CONNECTION_KEY,
    );
  });
});

describe("a run on a harness provider", () => {
  it("generates with no Connection at all", async () => {
    const stored = await openStoredSource({ provider: "claude-code" });
    const { pr, payload } = await trigger(HEAD_1);

    await makeTask({ runSettings: stored.runSettings })(payload);

    expect((await readRow(pr))?.status).toBe(GenerationStatuses.SUCCEEDED);
    expect(stored.handedKeys).toEqual([undefined]);
  });
});
