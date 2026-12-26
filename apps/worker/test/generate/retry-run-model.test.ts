// A retry over stored parts finishes on the provider and model that wrote
// them, so one brief never mixes two models. Driven through the real settings
// source over the harness's store, reopened where a test restarts the worker.
import {
  GeneratorError,
  GeneratorErrorKinds,
  type ConfigError,
  type Generator,
  type GeneratorConfig,
} from "generators";
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import { DEFAULT_LINK_FETCH } from "generators/link-fetch";
import {
  createArtifactStore,
  createGenerationPartStore,
  createGenerationProjection,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type PullRequestRow,
} from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { ConnectionTypes, type ConnectionType } from "types/connections";
import { GenerationStatuses } from "types/generations";
import type { Effort } from "types/generator-config";
import { DailyCaps, type DailyCap } from "types/instance-settings";
import type { Result } from "types/utils";
import { describe, expect, it } from "vitest";
import {
  BASE,
  captureLogger,
  ctx,
  harness,
  HEAD_1,
  makeConnectionError,
  makeMultiCallGitHub,
  makeTarget,
  makeTask,
  SECOND_ATTEMPT,
  setUpHarness,
  stubConnectionSource,
  stubThreeGroupGenerator,
  trigger,
  type CapturedLogger,
  type ThreeGroupStubGenerator,
} from "./helpers";
import type { ConnectionSource } from "../../src/connections";
import { seedInstanceSettings } from "../../src/first-boot";
import { createRateLimitGates } from "../../src/rate-limit-gate";
import { createRunSettingsSource } from "../../src/run-settings";
import type { RunSettingsSource } from "../../src/run-settings/types";

setUpHarness();

const WRITER_MODEL = "claude-sonnet-5-5";
const SAVED_MODEL = "claude-opus-5-5";
const OTHER_PROVIDER_MODEL = "gpt-5.5";

const WRITER = {
  provider: "anthropic",
  model: WRITER_MODEL,
} satisfies GeneratorConfig;
const SAVED = {
  provider: "anthropic",
  model: SAVED_MODEL,
} satisfies GeneratorConfig;
const OTHER_PROVIDER = {
  provider: "openai",
  model: OTHER_PROVIDER_MODEL,
} satisfies GeneratorConfig;

/** A three-group stub that stamps what it writes with `config`'s provider and model. */
function stubStampedGenerator(
  config: GeneratorConfig,
): ThreeGroupStubGenerator {
  const inner = stubThreeGroupGenerator();
  const stamped: ThreeGroupStubGenerator = {
    calls: inner.calls,
    failOn: (label, error) => inner.failOn(label, error),
    generate: (req) => inner.generate(req),
    origin: (effort: Effort) => ({
      provider: config.provider,
      model: config.model ?? "no-model",
      effort,
    }),
  };
  return stamped;
}

/** The provider's answer to a call that names a model it no longer serves. */
function makeModelGoneError(): GeneratorError {
  const cause = Object.assign(new Error("NotFoundError (status 404): "), {
    status: 404,
  });
  return new GeneratorError(
    GeneratorErrorKinds.CONFIG,
    "404 model: claude-sonnet-5-5",
    { cause },
  );
}

function nameBlock(config: GeneratorConfig): string {
  return `${config.provider}/${config.model ?? "default"}`;
}

/** One instance across the worker's restarts: its stub generators, its Connections and its log. */
interface Instance {
  /** The stub every build of `config`'s block answers with, restarts included. */
  generatorFor(config: GeneratorConfig): ThreeGroupStubGenerator;
  /** The source a worker process holds; a second call is a restart. */
  openSource(): RunSettingsSource;
  /** Removes the provider's Connection, as an Operator does. */
  removeConnection(type: ConnectionType): void;
  /** Every later build of `config`'s block is refused with `error`. */
  refuseBuild(config: GeneratorConfig, error: ConfigError): void;
  readonly log: CapturedLogger;
}

/** The first boot of a file naming `WRITER` under forced multi-call. */
async function bootInstance(): Promise<Instance> {
  const log = captureLogger();
  const fileGenerator: GeneratorConfig = {
    ...WRITER,
    effort: "low",
    forceMultiCall: true,
  };
  await seedInstanceSettings(
    harness.handle,
    {
      fileSettingValues: { maxGenerationsPerDay: null, debounceSeconds: null },
      generator: fileGenerator,
      linkFetch: DEFAULT_LINK_FETCH,
    },
    log.logger,
  );

  const generators = new Map<string, ThreeGroupStubGenerator>();
  const refusals = new Map<string, ConfigError>();
  const gone = new Set<ConnectionType>();
  const everyConnection = stubConnectionSource();
  const connections: ConnectionSource = {
    async read() {
      const reading = await everyConnection.read();
      const opened = reading.opened.filter((row) => !gone.has(row.type));
      return { ...reading, opened };
    },
    markFailing: (id, error) => everyConnection.markFailing(id, error),
  };

  function generatorFor(config: GeneratorConfig): ThreeGroupStubGenerator {
    const name = nameBlock(config);
    const kept = generators.get(name) ?? stubStampedGenerator(config);
    generators.set(name, kept);
    return kept;
  }
  function buildGenerator(
    config: GeneratorConfig,
  ): Promise<Result<Generator, ConfigError>> {
    const refusal = refusals.get(nameBlock(config));
    if (refusal !== undefined) {
      return Promise.resolve({ ok: false, error: refusal });
    }
    return Promise.resolve({ ok: true, value: generatorFor(config) });
  }

  return {
    generatorFor,
    openSource: () =>
      createRunSettingsSource({
        reader: createInstanceSettingsReader(
          createInstanceSettingsStore(harness.handle),
        ),
        fileGenerator,
        buildGenerator,
        connections,
        envSecrets: [],
        rateLimits: createRateLimitGates(log.logger),
        log: log.logger,
      }),
    removeConnection: (type) => void gone.add(type),
    refuseBuild: (config, error) => void refusals.set(nameBlock(config), error),
    log,
  };
}

interface FailedFirstAttempt {
  readonly pr: PullRequestRow;
  /** Runs the head's retry on `runSettings`, under `dailyCap` when one is given. */
  retry(runSettings: RunSettingsSource, dailyCap?: DailyCap): Promise<void>;
}

/** A first attempt on `WRITER` that stores the grouping and detail:1, then fails detail:2 for a retry. */
async function failFirstAttempt(
  instance: Instance,
  runSettings: RunSettingsSource,
): Promise<FailedFirstAttempt> {
  const { pr, payload } = await trigger(HEAD_1);
  const github = makeMultiCallGitHub(HEAD_1);
  const writer = instance.generatorFor(WRITER);
  writer.failOn("detail:2", makeConnectionError());
  await expect(
    makeTask({ github, runSettings, log: instance.log.logger })(payload),
  ).rejects.toThrow("Connection error");
  writer.calls.length = 0;
  return {
    pr,
    retry: (source, dailyCap = DailyCaps.UNLIMITED) =>
      makeTask({
        github,
        runSettings: source,
        log: instance.log.logger,
        dailyCap,
      })(payload, { job: SECOND_ATTEMPT }),
  };
}

async function listPartKeys(pr: PullRequestRow): Promise<string[]> {
  const parts = createGenerationPartStore(harness.handle, ctx);
  const rows = await parts.listForSpan({
    pullRequestId: pr.id,
    baseSha: BASE,
    headSha: HEAD_1,
  });
  return rows.map((row) => row.partKey);
}

async function readBrief(pr: PullRequestRow) {
  return createArtifactStore(harness.handle, ctx).briefs.get(
    pr.id,
    BASE,
    HEAD_1,
  );
}

/** Every attempt row's provider and model, oldest first. */
async function listAttemptRunModels(): Promise<unknown[]> {
  const rows = await harness.raw(
    "select provider, model from generation_attempt order by id",
  );
  return rows.map((row) => [row["provider"], row["model"]]);
}

function listWarnings(log: CapturedLogger): unknown[] {
  return log
    .readLines()
    .filter((line) => line["level"] === "warn")
    .map((line) => line["msg"]);
}

describe("a retry over stored parts", () => {
  it("finishes on the model that wrote them when another was saved", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, {
      ...SAVED,
      effort: "high",
    });

    await retry(runSettings);

    expect(instance.generatorFor(WRITER).calls.slice(0, 1)).toEqual([
      "detail:2",
    ]);
    expect(instance.generatorFor(SAVED).calls).toEqual([]);
    const brief = await readBrief(pr);
    expect(brief?.model).toBe(WRITER_MODEL);
    expect(brief?.effort).toBe("high");
  });

  it("finishes on the model that wrote them after a restart", async () => {
    const instance = await bootInstance();
    const { pr, retry } = await failFirstAttempt(
      instance,
      instance.openSource(),
    );
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, SAVED);

    await retry(instance.openSource());

    expect(instance.generatorFor(SAVED).calls).toEqual([]);
    expect((await readBrief(pr))?.model).toBe(WRITER_MODEL);
  });

  it("records the writer's provider and model on both attempt rows", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { retry } = await failFirstAttempt(instance, runSettings);
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, SAVED);

    await retry(runSettings);

    expect(await listAttemptRunModels()).toEqual([
      ["anthropic", WRITER_MODEL],
      ["anthropic", WRITER_MODEL],
    ]);
  });

  it("starts over on the saved provider once the writer's Connection is gone", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    await setTestSettingValue(
      harness.handle,
      GENERATOR_SETTING_KEY,
      OTHER_PROVIDER,
    );
    instance.removeConnection(ConnectionTypes.ANTHROPIC);

    await retry(runSettings);

    expect(instance.generatorFor(WRITER).calls).toEqual([]);
    expect(instance.generatorFor(OTHER_PROVIDER).calls.slice(0, 3)).toEqual([
      "grouping",
      "detail:1",
      "detail:2",
    ]);
    expect((await readBrief(pr))?.model).toBe(OTHER_PROVIDER_MODEL);
    expect(listWarnings(instance.log)).toContain(
      "generate: the provider and model that wrote the stored part(s) can no longer run, taking the newest reading",
    );
  });

  it("keeps the parts when the claim that would start over is capped", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    await setTestSettingValue(
      harness.handle,
      GENERATOR_SETTING_KEY,
      OTHER_PROVIDER,
    );
    instance.removeConnection(ConnectionTypes.ANTHROPIC);

    await retry(runSettings, 1);

    expect(instance.generatorFor(OTHER_PROVIDER).calls).toEqual([]);
    expect(await listPartKeys(pr)).toEqual(["grouping", "detail:1"]);
  });

  it("keeps the parts while the gone Connection's provider is still saved", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    instance.removeConnection(ConnectionTypes.ANTHROPIC);

    await expect(retry(runSettings)).resolves.toBeUndefined();

    const projection = createGenerationProjection(harness.handle, ctx);
    expect(await projection.get(makeTarget(pr, HEAD_1))).toMatchObject({
      status: GenerationStatuses.FAILED,
      errorCode: "generation-config",
    });
    expect(await listPartKeys(pr)).toEqual(["grouping", "detail:1"]);
  });

  it("starts over on parts a previous release stored with no provider", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    await harness.raw(
      "update generation_part set provider = null, model = null",
    );

    await retry(runSettings);

    expect(instance.generatorFor(WRITER).calls.slice(0, 3)).toEqual([
      "grouping",
      "detail:1",
      "detail:2",
    ]);
    expect(await readBrief(pr)).toBeDefined();
    expect(listWarnings(instance.log)).toContain(
      "generate: stored part(s) on another provider or model, starting the run over",
    );
  });

  it("starts over on parts written on a provider this release does not know", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    await harness.raw("update generation_part set provider = 'retired'");

    await retry(runSettings);

    expect(instance.generatorFor(WRITER).calls.slice(0, 1)).toEqual([
      "grouping",
    ]);
    expect((await readBrief(pr))?.model).toBe(WRITER_MODEL);
  });

  it("drops the parts when the provider no longer serves their model", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, SAVED);
    instance.generatorFor(WRITER).failOn("detail:2", makeModelGoneError());

    await expect(retry(runSettings)).resolves.toBeUndefined();

    expect(await listPartKeys(pr)).toEqual([]);
    expect(listWarnings(instance.log)).toContain(
      "generate: the provider no longer serves the model that wrote the stored part(s), deleting them so a re-trigger runs on the saved model",
    );

    await retry(runSettings);

    expect(instance.generatorFor(SAVED).calls.slice(0, 3)).toEqual([
      "grouping",
      "detail:1",
      "detail:2",
    ]);
    expect((await readBrief(pr))?.model).toBe(SAVED_MODEL);
  });

  it("keeps the parts when the provider refuses a call for another reason", async () => {
    const instance = await bootInstance();
    const runSettings = instance.openSource();
    const { pr, retry } = await failFirstAttempt(instance, runSettings);
    instance
      .generatorFor(WRITER)
      .failOn(
        "detail:2",
        new GeneratorError(GeneratorErrorKinds.CONFIG, "400 invalid request"),
      );

    await expect(retry(runSettings)).resolves.toBeUndefined();

    expect(await listPartKeys(pr)).toEqual(["grouping", "detail:1"]);
  });

  it("keeps the parts when the writer's model cannot be built for now", async () => {
    const instance = await bootInstance();
    const { pr, retry } = await failFirstAttempt(
      instance,
      instance.openSource(),
    );
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, SAVED);
    instance.refuseBuild(WRITER, {
      code: "invalid",
      message: "the provider did not answer",
      issues: ["the provider did not answer"],
      transient: true,
    });

    await expect(retry(instance.openSource())).rejects.toThrow(
      "the provider did not answer",
    );

    expect(instance.generatorFor(SAVED).calls).toEqual([]);
    expect(await listPartKeys(pr)).toEqual(["grouping", "detail:1"]);
  });
});

describe("a run with no stored parts", () => {
  it("ends a block refused for good as a config failure with its text", async () => {
    const instance = await bootInstance();
    instance.refuseBuild(WRITER, {
      code: "invalid",
      message: "the claude CLI is not installed",
      issues: ["the claude CLI is not installed"],
    });
    const { pr, payload } = await trigger(HEAD_1);

    await expect(
      makeTask({
        github: makeMultiCallGitHub(HEAD_1),
        runSettings: instance.openSource(),
        log: instance.log.logger,
      })(payload),
    ).resolves.toBeUndefined();

    const projection = createGenerationProjection(harness.handle, ctx);
    expect(await projection.get(makeTarget(pr, HEAD_1))).toMatchObject({
      status: GenerationStatuses.FAILED,
      errorCode: "generation-config",
      errorParams: {
        detail: "the claude CLI is not installed",
      },
    });
  });

  it("generates on the saved model and records it on its attempt row", async () => {
    const instance = await bootInstance();
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, SAVED);
    const { pr, payload } = await trigger(HEAD_1);

    await makeTask({
      github: makeMultiCallGitHub(HEAD_1),
      runSettings: instance.openSource(),
    })(payload);

    expect((await readBrief(pr))?.model).toBe(SAVED_MODEL);
    expect(await listAttemptRunModels()).toEqual([["anthropic", SAVED_MODEL]]);
  });
});
