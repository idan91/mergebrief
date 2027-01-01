// A run settings reading and the provider's Connection: the generator is
// built on the Connection's key, the output secret guard scans for every
// Connection secret, and a key the provider refuses is read again once.
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import {
  ConfigErrorReasons,
  createGenerator,
  GeneratorError,
  GeneratorErrorKinds,
  type CreateGeneratorDeps,
  type Generator,
  type GeneratorConfig,
  type HandedApiKey,
} from "generators";
import { DEFAULT_LINK_FETCH } from "generators/link-fetch";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createProviderModelStore,
  formatJiraCredential,
  type ConnectionSummary,
  type KeyProvider,
} from "persistence";
import {
  seedConnection,
  setTestSettingValue,
  type SeedConnectionInput,
} from "persistence/testing";
import {
  ConnectionStates,
  ConnectionTypes,
  type ConnectionState,
} from "types/connections";
import { GenerationFailureCodes } from "types/generations";
import { InstanceConfigKeys } from "types/instance-config";
import type { Mutable } from "types/utils";
import type { JobHelpers } from "graphile-worker";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { createConnectionSource } from "../src/connections";
import { seedInstanceSettings } from "../src/first-boot";
import { createRateLimitGates } from "../src/rate-limit-gate";
import {
  ConnectionKeyRefusedError,
  ConnectionUnavailableError,
  createRunSettingsSource,
  RunSettingsError,
  type RunSettingsSource,
} from "../src/run-settings";
import { markConnectionFailing } from "../src/run-settings/logic/mark-failing";
import type { GeneratorBuilder } from "../src/run-settings/types";
import { createCheckConnectionTask } from "../src/task/check-connection";
import { classifyFailure, PermanentJobError } from "../src/task/failure";
import {
  collectOutputSecrets,
  OutputSecretError,
} from "../src/task/generate/logic/output-secret";
import {
  captureLogger,
  makeRateLimitError,
  makeTrackerTransports,
  stubAdapter,
  stubNoGitHubCheck,
} from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";
import { JIRA_EMAIL, JIRA_TOKEN } from "./helpers";

const shared = registerSharedPglite();

const KEY_REF = "SETTINGS_KEY_V1";
const KEYS = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});
const LIVE_KEY = "sk-ant-api03-live-key-0123456789abcdef";
const NEW_KEY = "sk-ant-api03-replacing-key-aaaabbbbcccc";
const PENDING_KEY = "sk-ant-api03-pending-key-ddddeeeeffff";
const RETIRED_KEY = "sk-ant-api03-retired-key-fedcba9876543210";
const ANTHROPIC_FILE: GeneratorConfig = { provider: "anthropic" };
const OUTPUT_SCHEMA = z.object({ summary: z.string() });

afterEach(() => {
  vi.unstubAllGlobals();
});

function seed(
  overrides: Partial<SeedConnectionInput> = {},
): Promise<ConnectionSummary> {
  const type = overrides.type ?? ConnectionTypes.ANTHROPIC;
  const hosts = {
    [ConnectionTypes.ANTHROPIC]: "https://api.anthropic.com",
    [ConnectionTypes.OPENAI]: "https://api.openai.com",
    [ConnectionTypes.OPENROUTER]: "https://openrouter.ai",
    [ConnectionTypes.NOTION]: "https://api.notion.com",
    [ConnectionTypes.JIRA]: "https://acme.atlassian.net",
    [ConnectionTypes.GITHUB]: "https://api.github.com",
  };
  return seedConnection(shared.handle, {
    type,
    state: ConnectionStates.ACTIVE,
    secret: LIVE_KEY,
    host: hosts[type],
    keyProvider: KEYS,
    keyRef: KEY_REF,
    ...overrides,
  });
}

/** What saving another key does to the live row: it is retired, and the new key is the type's live one. */
async function replaceLiveKey(secret: string): Promise<ConnectionSummary> {
  await shared.raw(
    "update connection set state = 'retired', retired_at = now() where state in ('active', 'failing')",
  );
  return seed({ secret });
}

interface Build {
  readonly config: GeneratorConfig;
  readonly apiKey: HandedApiKey | undefined;
  /** How many calls this build's generator took. */
  calls: number;
}

interface StubBuilder {
  readonly build: GeneratorBuilder;
  readonly builds: Build[];
  /** What every built generator answers; a test replaces it. */
  answer: (build: Build) => unknown;
}

/** A builder whose generators answer `answer`, parsed through the request's own schema. */
function stubBuilder(): StubBuilder {
  const builder: StubBuilder = {
    builds: [],
    answer: () => ({ summary: "a brief with no secret in it" }),
    build: (config, apiKey) => {
      const build: Build = { config, apiKey, calls: 0 };
      builder.builds.push(build);
      const generator: Generator = {
        generate: async (req) => {
          build.calls += 1;
          return req.schema.parse(builder.answer(build));
        },
        origin: (effort) => ({ provider: "stub", model: "stub-model", effort }),
      };
      return Promise.resolve({ ok: true, value: stubAdapter(generator) });
    },
  };
  return builder;
}

interface SourceInputs {
  readonly file?: GeneratorConfig;
  readonly keyProvider?: KeyProvider;
  readonly env?: Record<string, string>;
}

interface OpenedSource {
  readonly source: RunSettingsSource;
  /** How many times the Connections were read so far. */
  readonly countConnectionReads: () => number;
  readonly readLogLines: () => Array<Record<string, unknown>>;
}

/** The real source over the real settings and Connection stores, after the first boot of `file`. */
async function openSource(
  buildGenerator: GeneratorBuilder,
  inputs: SourceInputs = {},
): Promise<OpenedSource> {
  const file = inputs.file ?? ANTHROPIC_FILE;
  const log = captureLogger();
  await seedInstanceSettings(
    shared.handle,
    {
      fileSettingValues: { maxGenerationsPerDay: null, debounceSeconds: null },
      generator: file,
      linkFetch: DEFAULT_LINK_FETCH,
    },
    log.logger,
  );
  const settings = createInstanceSettingsStore(shared.handle);
  const connections = createConnectionSource({
    store: createConnectionStore(shared.handle),
    keyProvider: inputs.keyProvider ?? KEYS,
    fileGenerator: file,
    log: log.logger,
  });
  let connectionReads = 0;
  const source = createRunSettingsSource({
    reader: createInstanceSettingsReader(settings),
    fileGenerator: file,
    buildGenerator,
    connections: {
      read: () => {
        connectionReads += 1;
        return connections.read();
      },
      markFailing: (id, error) => connections.markFailing(id, error),
    },
    envSecrets: collectOutputSecrets(inputs.env ?? {}),
    rateLimits: createRateLimitGates(log.logger),
    log: log.logger,
  });
  return {
    source,
    countConnectionReads: () => connectionReads,
    readLogLines: log.readLines,
  };
}

function generate(
  generator: Generator,
  signal: AbortSignal = new AbortController().signal,
): Promise<{ summary: string }> {
  return generator.generate({
    signal,
    schema: OUTPUT_SCHEMA,
    system: "system",
    user: "user",
    effort: "medium",
    label: "brief",
  });
}

function makeAuthRefusal(message = "401 authentication_error"): GeneratorError {
  return new GeneratorError(GeneratorErrorKinds.AUTH, message);
}

function listConnections() {
  return createConnectionStore(shared.handle).list();
}

describe("a reading's generator for an API provider", () => {
  it("sends the Connection's key to the provider, never the env's", async () => {
    const file: GeneratorConfig = { provider: "openai", model: "gpt-test-1" };
    const env = { OPENAI_API_KEY: "sk-proj-env-key-that-is-not-read-0000" };
    await seed({ type: ConnectionTypes.OPENAI });
    const authorizations: (string | null)[] = [];
    vi.stubGlobal("fetch", async (_input: unknown, init?: RequestInit) => {
      authorizations.push(new Headers(init?.headers).get("authorization"));
      return Response.json({ id: "gpt-test-1" });
    });
    const buildOnRegistry: GeneratorBuilder = (config, apiKey) => {
      const deps: Mutable<CreateGeneratorDeps> = { env, failureDir: tmpdir() };
      if (apiKey !== undefined) {
        deps.apiKey = apiKey;
      }
      return createGenerator(config, deps);
    };

    const { source } = await openSource(buildOnRegistry, { file, env });
    await source.read();

    expect(authorizations).toEqual([`Bearer ${LIVE_KEY}`]);
  });

  it("waits out a rate limit under the call's own abort signal", async () => {
    await seed();
    const builder = stubBuilder();
    builder.answer = () => {
      throw makeRateLimitError();
    };
    const { source, readLogLines } = await openSource(builder.build);
    const reading = await source.read();
    const stop = new AbortController();
    const reason = new Error("head advanced");

    const call = generate(reading.generator, stop.signal);
    await vi.waitFor(() =>
      expect(readLogLines()).toContainEqual(
        expect.objectContaining({
          msg: expect.stringContaining("rate limit was hit"),
        }),
      ),
    );
    stop.abort(reason);

    await expect(call).rejects.toBe(reason);
    expect(builder.builds[0]?.calls).toBe(1);
  });

  it("is built on the live Connection's key", async () => {
    await seed();
    await seed({ state: ConnectionStates.RETIRED, secret: RETIRED_KEY });
    await seed({ state: ConnectionStates.PENDING, secret: PENDING_KEY });
    const builder = stubBuilder();

    const { source } = await openSource(builder.build);
    await source.read();

    expect(builder.builds.map((build) => build.apiKey?.value)).toEqual([
      LIVE_KEY,
    ]);
    expect(builder.builds[0]?.apiKey?.rejectedAdvice).toContain(
      "the anthropic Connection",
    );
  });

  it("runs on a failing Connection's key, which is still the one in use", async () => {
    await seed({ state: ConnectionStates.FAILING });
    const builder = stubBuilder();

    const { source } = await openSource(builder.build);
    await source.read();

    expect(builder.builds.map((build) => build.apiKey?.value)).toEqual([
      LIVE_KEY,
    ]);
  });

  it("is not rebuilt while the live row stays the same", async () => {
    await seed();
    const builder = stubBuilder();
    const { source } = await openSource(builder.build);

    await source.read();
    await seed({ state: ConnectionStates.PENDING, secret: PENDING_KEY });
    await source.read();

    expect(builder.builds).toHaveLength(1);
  });

  it("is rebuilt on the new key once the live row is replaced", async () => {
    await seed();
    const builder = stubBuilder();
    const { source } = await openSource(builder.build);

    await source.read();
    await replaceLiveKey(NEW_KEY);
    await source.read();

    expect(builder.builds.map((build) => build.apiKey?.value)).toEqual([
      LIVE_KEY,
      NEW_KEY,
    ]);
  });
});

describe("a reading with no Connection to take the key from", () => {
  async function readRefusal(inputs: SourceInputs = {}) {
    const builder = stubBuilder();
    const { source } = await openSource(builder.build, inputs);
    const refusal: unknown = await source
      .read()
      .catch((error: unknown) => error);
    return { refusal, builder, source };
  }

  it("fails for good, naming the Connection and what an Operator does", async () => {
    const { refusal, builder } = await readRefusal();

    expect(refusal).toBeInstanceOf(ConnectionUnavailableError);
    expect(refusal).toBeInstanceOf(PermanentJobError);
    expect(refusal).toMatchObject({
      connectionType: ConnectionTypes.ANTHROPIC,
      message: expect.stringContaining("the anthropic Connection"),
    });
    expect(String(refusal)).toContain("an Operator saves");
    expect(String(refusal)).not.toMatch(/API_KEY|apiKeyEnv|variable/);
    expect(builder.builds).toEqual([]);
  });

  it("is a generation-config failure whose detail is the message", async () => {
    const { refusal } = await readRefusal();

    expect(classifyFailure(refusal)).toEqual({
      code: GenerationFailureCodes.GENERATION_CONFIG,
      params: {
        detail: expect.stringContaining("the anthropic Connection"),
      },
    });
  });

  it("does not take a pending or a retired key for the live one", async () => {
    await seed({ state: ConnectionStates.PENDING, secret: PENDING_KEY });
    await seed({ state: ConnectionStates.RETIRED, secret: RETIRED_KEY });

    const { refusal, builder } = await readRefusal();

    expect(refusal).toBeInstanceOf(ConnectionUnavailableError);
    expect(builder.builds).toEqual([]);
  });

  it("does not open a key saved for another host", async () => {
    await seed();
    const file: GeneratorConfig = {
      provider: "anthropic",
      baseUrl: "https://gateway.internal.example",
    };

    const { refusal, builder } = await readRefusal({ file });

    expect(refusal).toBeInstanceOf(ConnectionUnavailableError);
    expect(String(refusal)).toContain("saved for another host");
    expect(builder.builds).toEqual([]);
  });

  it("fails when the live row does not open under the settings key", async () => {
    await seed();

    const { refusal } = await readRefusal({
      keyProvider: createEnvKeyProvider({}),
    });

    expect(refusal).toBeInstanceOf(ConnectionUnavailableError);
    expect(String(refusal)).toContain("settings key");
  });

  it("leaves the process with no current reading", async () => {
    const { source } = await readRefusal();

    expect(source.current()).toBeUndefined();
  });

  it("reads again once the Connection is saved", async () => {
    const { source, builder } = await readRefusal();
    await seed();

    await source.read();

    expect(builder.builds.map((build) => build.apiKey?.value)).toEqual([
      LIVE_KEY,
    ]);
  });
});

describe("a reading for a harness provider", () => {
  const HARNESS_FILE: GeneratorConfig = { provider: "claude-code" };

  it("builds with no Connection and no key handed in", async () => {
    const builder = stubBuilder();
    const { source } = await openSource(builder.build, { file: HARNESS_FILE });

    const reading = await source.read();

    expect(await generate(reading.generator)).toEqual({
      summary: "a brief with no secret in it",
    });
    expect(builder.builds.map((build) => build.apiKey)).toEqual([undefined]);
  });

  it("hands a rate limit on at once, with no wait of the worker's own", async () => {
    const builder = stubBuilder();
    const refusal = makeRateLimitError();
    builder.answer = () => {
      throw refusal;
    };
    const { source } = await openSource(builder.build, { file: HARNESS_FILE });

    const reading = await source.read();

    await expect(generate(reading.generator)).rejects.toBe(refusal);
    expect(builder.builds[0]?.calls).toBe(1);
  });

  it("still guards its output against a Connection's secret", async () => {
    await seed({ state: ConnectionStates.RETIRED, secret: RETIRED_KEY });
    const builder = stubBuilder();
    builder.answer = () => ({ summary: `leaked ${RETIRED_KEY}` });
    const { source } = await openSource(builder.build, { file: HARNESS_FILE });

    const reading = await source.read();

    await expect(generate(reading.generator)).rejects.toBeInstanceOf(
      OutputSecretError,
    );
  });
});

describe("the output secret guard of a reading", () => {
  const ENV_SECRET = "ghs_an_env_held_token_0123456789";

  async function readGuarded(answer: string) {
    await seed();
    await seed({ state: ConnectionStates.PENDING, secret: PENDING_KEY });
    await seed({ state: ConnectionStates.RETIRED, secret: RETIRED_KEY });
    const builder = stubBuilder();
    builder.answer = () => ({ summary: answer });
    const { source } = await openSource(builder.build, {
      env: { GITHUB_TOKEN: ENV_SECRET },
    });
    const reading = await source.read();
    return generate(reading.generator).catch((error: unknown) => error);
  }

  const SECRETS = [
    ["the live", LIVE_KEY],
    ["a pending", PENDING_KEY],
    ["a retired", RETIRED_KEY],
  ] as const;

  it.each(SECRETS)("catches %s secret written as it is", async (_name, key) => {
    const caught = await readGuarded(`the key is ${key}, keep it safe`);

    expect(caught).toBeInstanceOf(OutputSecretError);
    expect(caught).toMatchObject({
      hit: { fieldPath: "summary", envVar: "the anthropic Connection" },
    });
    expect(String(caught)).not.toContain(key);
  });

  it.each(SECRETS)(
    "catches %s secret written as base64",
    async (_name, key) => {
      const encoded = Buffer.from(key).toString("base64");

      expect(await readGuarded(encoded)).toBeInstanceOf(OutputSecretError);
    },
  );

  it.each(SECRETS)("catches %s secret written as hex", async (_name, key) => {
    const encoded = Buffer.from(key).toString("hex");

    expect(await readGuarded(encoded)).toBeInstanceOf(OutputSecretError);
  });

  it("still catches a secret the env holds", async () => {
    const caught = await readGuarded(`token ${ENV_SECRET}`);

    expect(caught).toMatchObject({ hit: { envVar: "GITHUB_TOKEN" } });
  });

  it("catches a Jira account's token on its own, and lets its email through", async () => {
    await seed();
    await seedJira();
    const builder = stubBuilder();
    const { source } = await openSource(builder.build);
    const reading = await source.read();

    builder.answer = () => ({ summary: `the ticket came with ${JIRA_TOKEN}` });
    const caught = await generate(reading.generator).catch(
      (error: unknown) => error,
    );
    builder.answer = () => ({ summary: `ask ${JIRA_EMAIL}` });
    const passed = await generate(reading.generator);

    expect(caught).toBeInstanceOf(OutputSecretError);
    expect(caught).toMatchObject({
      hit: { fieldPath: "summary", envVar: "the jira Connection" },
    });
    expect(passed).toEqual({ summary: `ask ${JIRA_EMAIL}` });
  });

  it("lets an output with no secret through", async () => {
    expect(await readGuarded("nothing secret here")).toEqual({
      summary: "nothing secret here",
    });
  });

  it("scans for a secret saved after the generator was built", async () => {
    await seed();
    const builder = stubBuilder();
    builder.answer = () => ({ summary: PENDING_KEY });
    const { source } = await openSource(builder.build);
    const before = await source.read();
    await seed({ state: ConnectionStates.PENDING, secret: PENDING_KEY });

    const after = await source.read();

    expect(await generate(before.generator)).toEqual({ summary: PENDING_KEY });
    await expect(generate(after.generator)).rejects.toBeInstanceOf(
      OutputSecretError,
    );
    expect(builder.builds).toHaveLength(1);
  });

  it("leaves a row that does not open out, and names it by type and id", async () => {
    const live = await seed();
    const stranded = await seed({
      state: ConnectionStates.RETIRED,
      secret: RETIRED_KEY,
      host: "another-host.example",
    });
    const builder = stubBuilder();
    builder.answer = () => ({ summary: RETIRED_KEY });
    const { source, readLogLines } = await openSource(builder.build);

    const reading = await source.read();

    expect(await generate(reading.generator)).toEqual({ summary: RETIRED_KEY });
    expect(readLogLines()).toContainEqual(
      expect.objectContaining({
        connectionType: ConnectionTypes.ANTHROPIC,
        connectionId: stranded.id,
      }),
    );
    expect(JSON.stringify(readLogLines())).not.toContain(live.id);
  });
});

describe("a call the provider refuses as provider-auth", () => {
  /** Generators built on `refusedKey` refuse every call; any other key answers. */
  function refuseKey(
    builder: StubBuilder,
    refusedKey: string,
    message?: string,
  ) {
    builder.answer = (build) => {
      if (build.apiKey?.value === refusedKey) {
        throw makeAuthRefusal(message);
      }
      return { summary: `answered on build ${builder.builds.indexOf(build)}` };
    };
  }

  it("is repeated once on the key saved since the claim, and succeeds", async () => {
    await seed();
    const builder = stubBuilder();
    refuseKey(builder, LIVE_KEY);
    const { source } = await openSource(builder.build);
    const reading = await source.read();
    const replaced = await replaceLiveKey(NEW_KEY);

    const output = await generate(reading.generator);

    expect(output).toEqual({ summary: "answered on build 1" });
    expect(
      builder.builds.map((build) => [build.apiKey?.value, build.calls]),
    ).toEqual([
      [LIVE_KEY, 1],
      [NEW_KEY, 1],
    ]);
    const rows = await listConnections();
    expect(rows.find((row) => row.id === replaced.id)?.state).toBe(
      ConnectionStates.ACTIVE,
    );
  });

  it("sends the run's later calls on the new key at once", async () => {
    await seed();
    const builder = stubBuilder();
    refuseKey(builder, LIVE_KEY);
    const { source } = await openSource(builder.build);
    const reading = await source.read();
    await replaceLiveKey(NEW_KEY);

    await generate(reading.generator);
    await generate(reading.generator);

    expect(builder.builds.map((build) => build.calls)).toEqual([1, 2]);
  });

  it("guards the repeated call against the key it replaced", async () => {
    await seed();
    const builder = stubBuilder();
    builder.answer = (build) => {
      if (build.apiKey?.value === LIVE_KEY) {
        throw makeAuthRefusal();
      }
      return { summary: `the old key was ${LIVE_KEY}` };
    };
    const { source } = await openSource(builder.build);
    const reading = await source.read();
    await replaceLiveKey(NEW_KEY);

    await expect(generate(reading.generator)).rejects.toBeInstanceOf(
      OutputSecretError,
    );
  });

  it("stands when the key is unchanged, and marks the Connection failing", async () => {
    const live = await seed();
    const builder = stubBuilder();
    refuseKey(builder, LIVE_KEY);
    const { source } = await openSource(builder.build);
    const reading = await source.read();

    const caught = await generate(reading.generator).catch(
      (error: unknown) => error,
    );

    expect(caught).toBeInstanceOf(GeneratorError);
    expect(classifyFailure(caught)).toEqual({
      code: GenerationFailureCodes.PROVIDER_AUTH,
    });
    expect(builder.builds.map((build) => build.calls)).toEqual([1]);
    expect(await listConnections()).toEqual([
      expect.objectContaining({
        id: live.id,
        state: ConnectionStates.FAILING,
        lastCheckError: "401 authentication_error",
      }),
    ]);
  });

  it("stores a refusal with no credential in it", async () => {
    await seed();
    const builder = stubBuilder();
    const sentinel =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzZW50aW5lbCJ9.c2lnbmF0dXJl";
    refuseKey(builder, LIVE_KEY, `401 invalid credentials for ${sentinel}`);
    const { source, readLogLines } = await openSource(builder.build);
    const reading = await source.read();

    await generate(reading.generator).catch((error: unknown) => error);

    const [row] = await listConnections();
    expect(row?.lastCheckError).toContain("401 invalid credentials");
    expect(row?.lastCheckError).not.toContain(sentinel);
    expect(row?.lastCheckError).not.toContain(LIVE_KEY);
    expect(JSON.stringify(readLogLines())).not.toContain(LIVE_KEY);
    expect(JSON.stringify(readLogLines())).not.toContain(sentinel);
  });

  it("marks the new Connection too when the provider refuses its key", async () => {
    await seed();
    const builder = stubBuilder();
    builder.answer = () => {
      throw makeAuthRefusal();
    };
    const { source } = await openSource(builder.build);
    const reading = await source.read();
    const replaced = await replaceLiveKey(NEW_KEY);

    const caught = await generate(reading.generator).catch(
      (error: unknown) => error,
    );

    expect(caught).toBeInstanceOf(GeneratorError);
    expect(builder.builds.map((build) => build.calls)).toEqual([1, 1]);
    const rows = await listConnections();
    expect(rows.find((row) => row.id === replaced.id)?.state).toBe(
      ConnectionStates.FAILING,
    );
  });

  it("reads the Connection once for calls refused together", async () => {
    await seed();
    const builder = stubBuilder();
    refuseKey(builder, LIVE_KEY);
    const { source, countConnectionReads } = await openSource(builder.build);
    const reading = await source.read();
    await replaceLiveKey(NEW_KEY);
    const readsAtClaim = countConnectionReads();

    const outputs = await Promise.all([
      generate(reading.generator),
      generate(reading.generator),
    ]);

    expect(outputs).toHaveLength(2);
    expect(builder.builds.map((build) => build.calls)).toEqual([2, 2]);
    expect(countConnectionReads() - readsAtClaim).toBe(1);
  });

  it("leaves any other provider failure and the Connection alone", async () => {
    await seed();
    const builder = stubBuilder();
    builder.answer = () => {
      throw new GeneratorError(GeneratorErrorKinds.PROVIDER_TRANSIENT, "503");
    };
    const { source, countConnectionReads } = await openSource(builder.build);
    const reading = await source.read();
    await replaceLiveKey(NEW_KEY);

    const readsAtClaim = countConnectionReads();

    await expect(generate(reading.generator)).rejects.toThrow("503");

    expect(countConnectionReads()).toBe(readsAtClaim);
    expect(builder.builds).toHaveLength(1);
    const states = (await listConnections()).map((row) => row.state);
    expect(states).not.toContain(ConnectionStates.FAILING);
  });
});

describe("a reading whose stored key the provider refuses at the build", () => {
  const OPENAI_FILE: GeneratorConfig = {
    provider: "openai",
    model: "gpt-test-1",
  };

  function refuseKeyAtBuild(issue: string): GeneratorBuilder {
    return () =>
      Promise.resolve({
        ok: false,
        error: {
          code: "invalid",
          message: "invalid generator configuration",
          issues: [issue],
          reason: ConfigErrorReasons.KEY_REJECTED,
        },
      });
  }

  it("ends provider-auth and marks the Connection failing", async () => {
    const live = await seed({ type: ConnectionTypes.OPENAI });
    vi.stubGlobal("fetch", async () =>
      Response.json(
        { error: { message: "Incorrect API key" } },
        { status: 401 },
      ),
    );
    const buildOnRegistry: GeneratorBuilder = (config, apiKey) => {
      const deps: Mutable<CreateGeneratorDeps> = {
        env: {},
        failureDir: tmpdir(),
      };
      if (apiKey !== undefined) {
        deps.apiKey = apiKey;
      }
      return createGenerator(config, deps);
    };
    const { source, readLogLines } = await openSource(buildOnRegistry, {
      file: OPENAI_FILE,
    });

    const caught = await source.read().catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(ConnectionKeyRefusedError);
    expect(caught).toBeInstanceOf(PermanentJobError);
    expect(classifyFailure(caught)).toEqual({
      code: GenerationFailureCodes.PROVIDER_AUTH,
    });
    const [row] = await listConnections();
    expect(row?.state).toBe(ConnectionStates.FAILING);
    expect(row?.lastCheckError).toContain("provider API key was rejected");
    expect(readLogLines()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        connectionType: "openai",
        connectionId: live.id,
      }),
    );
  });

  it("says why the Connection could not be marked failing", async () => {
    const live = await seed();
    const log = captureLogger();
    const reason = new Error(`deadlock detected near ${LIVE_KEY}`);
    const connections = {
      read: () => Promise.reject(reason),
      markFailing: () => Promise.reject(reason),
    };
    const secrets = collectOutputSecrets({ ANTHROPIC_API_KEY: LIVE_KEY });

    await markConnectionFailing(
      { type: ConnectionTypes.ANTHROPIC, connections, log: log.logger },
      { connectionId: live.id, secrets },
      "401 authentication_error",
    );

    expect(log.readLines()).toEqual([
      expect.objectContaining({
        level: "warn",
        connectionId: live.id,
        error: "deadlock detected near [ANTHROPIC_API_KEY]",
      }),
    ]);
  });

  it("names the Connection and what an Operator does, never the key", async () => {
    await seed();
    const { source } = await openSource(
      refuseKeyAtBuild(`the provider refused ${LIVE_KEY}`),
    );

    const caught = await source.read().catch((error: unknown) => error);

    expect(String(caught)).toContain(
      "the provider refused the key of the anthropic Connection: save a new key for it",
    );
    expect(String(caught)).not.toContain(LIVE_KEY);
    const [row] = await listConnections();
    expect(row?.lastCheckError).toContain("the provider refused");
    expect(row?.lastCheckError).not.toContain(LIVE_KEY);
  });

  it("leaves the process with no current reading", async () => {
    await seed();
    const { source } = await openSource(refuseKeyAtBuild("key rejected"));

    await source.read().catch(() => undefined);

    expect(source.current()).toBeUndefined();
  });

  it("still refuses a build that fails for any other reason", async () => {
    await seed();
    const refuseModel: GeneratorBuilder = () =>
      Promise.resolve({
        ok: false,
        error: {
          code: "invalid",
          message: "invalid generator configuration",
          issues: ['model "gpt-none" not found on this provider'],
        },
      });
    const { source } = await openSource(refuseModel);

    const caught = await source.read().catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(RunSettingsError);
    expect(caught).not.toBeInstanceOf(PermanentJobError);
    const [row] = await listConnections();
    expect(row?.state).toBe(ConnectionStates.ACTIVE);
    expect(row?.lastCheckError).toBeUndefined();
  });
});

describe("a saved key that passed its check", () => {
  it("is the next claim's key, with the old key still guarded", async () => {
    await seed();
    const builder = stubBuilder();
    const { source } = await openSource(builder.build);
    await source.read();
    const saved = await seed({
      state: ConnectionStates.PENDING,
      secret: NEW_KEY,
    });
    const check = createCheckConnectionTask({
      store: createConnectionStore(shared.handle),
      models: createProviderModelStore(shared.handle),
      keyProvider: KEYS,
      fileGenerator: ANTHROPIC_FILE,
      settings: createInstanceSettingsReader(
        createInstanceSettingsStore(shared.handle),
      ),
      trackers: makeTrackerTransports(),
      github: stubNoGitHubCheck(),
      envSecrets: [],
      log: captureLogger().logger,
      fetch: async () =>
        Response.json({
          data: [{ type: "model", id: "claude-opus-5-5" }],
          has_more: false,
        }),
      maxRetries: 0,
    });

    await check({ connection_id: saved.id }, {
      job: { attempts: 1, max_attempts: 5 },
    } as JobHelpers);
    const reading = await source.read();
    const onNewKey = await generate(reading.generator);
    builder.answer = () => ({ summary: `leaked ${LIVE_KEY}` });
    const leaking = generate(reading.generator);

    expect(builder.builds.map((build) => build.apiKey?.value)).toEqual([
      LIVE_KEY,
      NEW_KEY,
    ]);
    expect(onNewKey).toEqual({ summary: "a brief with no secret in it" });
    await expect(leaking).rejects.toBeInstanceOf(OutputSecretError);
    const states = (await listConnections()).map((row) => row.state);
    expect(states.toSorted()).toEqual([
      ConnectionStates.ACTIVE,
      ConnectionStates.RETIRED,
    ]);
  });
});

const NOTION_TOKEN = "ntn_live_notion_token_0123456789";

function seedNotion(state: ConnectionState = ConnectionStates.ACTIVE) {
  return seed({
    type: ConnectionTypes.NOTION,
    host: "https://api.notion.com",
    secret: NOTION_TOKEN,
    state,
  });
}

function seedJira(state: ConnectionState = ConnectionStates.ACTIVE) {
  return seed({
    type: ConnectionTypes.JIRA,
    host: "https://acme.atlassian.net",
    secret: formatJiraCredential({ email: JIRA_EMAIL, token: JIRA_TOKEN }),
    state,
  });
}

describe("a reading's tracker access", () => {
  it("holds no tracker with no tracker Connection", async () => {
    await seed();

    const { source } = await openSource(stubBuilder().build);
    const settings = await source.read();

    expect(settings.trackerAccess).toEqual({
      contextSources: [],
      credentials: {},
    });
  });

  it("holds the live Notion token and its entry", async () => {
    await seed();
    await seedNotion();

    const { source } = await openSource(stubBuilder().build);
    const settings = await source.read();

    expect(settings.trackerAccess).toEqual({
      contextSources: [{ type: "notion" }],
      credentials: { notion: { token: NOTION_TOKEN } },
    });
  });

  it("holds the live Jira account, its site and the stored link hosts", async () => {
    await seed();
    await seedJira(ConnectionStates.FAILING);
    const { source } = await openSource(stubBuilder().build);
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.JIRA_LINK_HOSTS,
      ["jira.acme.com"],
    );

    const settings = await source.read();

    expect(settings.trackerAccess).toEqual({
      contextSources: [
        {
          type: "jira",
          site: "acme.atlassian.net",
          linkHosts: ["jira.acme.com"],
        },
      ],
      credentials: { jira: { email: JIRA_EMAIL, token: JIRA_TOKEN } },
    });
  });

  it.each([ConnectionStates.PENDING, ConnectionStates.RETIRED])(
    "holds no tracker whose row is %s",
    async (state) => {
      await seed();
      await seedNotion(state);
      await seedJira(state);

      const { source } = await openSource(stubBuilder().build);
      const settings = await source.read();

      expect(settings.trackerAccess.contextSources).toEqual([]);
    },
  );

  it("reads stored link hosts that do not parse as none, naming the key once", async () => {
    await seed();
    await seedJira();
    const { source, readLogLines } = await openSource(stubBuilder().build);
    await setTestSettingValue(
      shared.handle,
      InstanceConfigKeys.JIRA_LINK_HOSTS,
      ["https://not-a-host/"],
    );

    const settings = await source.read();
    await source.read();

    expect(settings.trackerAccess.contextSources).toEqual([
      { type: "jira", site: "acme.atlassian.net", linkHosts: [] },
    ]);
    const errors = readLogLines().filter(
      (line) => line["key"] === InstanceConfigKeys.JIRA_LINK_HOSTS,
    );
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(readLogLines())).not.toContain("not-a-host");
  });
});
