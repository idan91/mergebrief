// The generator settings over PGlite: the provider form, each knob and each
// CLI timer. What each save checks and in which order, when it needs the
// host passphrase, what the shipped image refuses, and what the audit row
// keeps of the change.
import {
  ApiErrorCodes,
  SETTINGS_PASSPHRASE_HEADER,
  encodeSettingsPassphrase,
  type GeneratorKnobSavedResponse,
  type GeneratorSavedResponse,
} from "contract";
import {
  listRunnableProviders,
  readGeneratorSettings,
  refuseUnreadableGeneratorRow,
} from "generators/generator-settings";
import { makeFakeGitHub } from "github/testing";
import {
  createInstanceSettingsStore,
  type KeyProvider,
  type ProviderModelInput,
} from "persistence";
import {
  seedConnection,
  seedProviderModels,
  setTestSettingValue,
  type SeedConnectionInput,
} from "persistence/testing";
import {
  ConnectionStates,
  ConnectionTypes,
  type ProviderConnectionType,
} from "types/connections";
import { FullRegenerations } from "types/generator-config";
import { InstanceConfigKeys } from "types/instance-config";
import { Runtimes } from "types/runtime";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { testLogger } from "./logging";
import {
  KEY_REF,
  REVIEWER_ID,
  SAME_ORIGIN_HEADERS,
  SECRET,
  brandReviewerId,
  createKeyProvider,
} from "./fixtures";
import {
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "./reviewer-github";
import { seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const ROOT = "/api/instance-settings";
const GENERATOR_PATH = `${ROOT}/generator`;
const GENERATOR_KEY = "generator";
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const SIXTEEN_MINUTES_MS = 16 * 60_000;
const PASSPHRASE = "correct horse battery";
const LIVE_SECRET = "sk-ant-test-0123456789abcdefWXYZ";
const OPUS = { provider: "anthropic", model: "claude-opus-5-5" } as const;
const IMAGE_PROVIDERS = listRunnableProviders(Runtimes.COMPOSE_WORKER);

const CLAUDE_MODELS: readonly ProviderModelInput[] = [
  { id: "claude-opus-5-5", rank: 0, isLead: true },
  { id: "claude-sonnet-5-5", rank: 1, isLead: true },
];

interface Save {
  readonly cookie: string;
  readonly body: unknown;
  readonly passphrase?: string;
}

describe("the generator settings", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;

  beforeEach(() => {
    kp = createKeyProvider();
  });

  function buildApp(overrides: Partial<AppDeps> = {}): ApiApp {
    const fake = makeFakeGitHub();
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      ...buildFakeInstallationDeps(fake),
      ...overrides,
    });
  }

  function buildGuardedApp(): ApiApp {
    return buildApp({
      settingsPassphrase: createSettingsPassphrase(PASSPHRASE),
    });
  }

  function buildImageApp(): ApiApp {
    return buildApp({ generatorProviders: IMAGE_PROVIDERS });
  }

  async function signInOperator(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return cookie;
  }

  function save(app: ApiApp, path: string, options: Save) {
    const headers: Record<string, string> = {
      ...SAME_ORIGIN_HEADERS,
      Cookie: `__Host-mergebrief_session=${options.cookie}`,
      "content-type": "application/json",
    };
    if (options.passphrase !== undefined) {
      headers[SETTINGS_PASSPHRASE_HEADER] = encodeSettingsPassphrase(
        options.passphrase,
      );
    }
    return app.request(path, {
      method: "PUT",
      headers,
      body: JSON.stringify(options.body),
    });
  }

  function seedKey(overrides: Partial<SeedConnectionInput> = {}) {
    return seedConnection(harness.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.ACTIVE,
      secret: LIVE_SECRET,
      keyProvider: kp,
      keyRef: KEY_REF,
      ...overrides,
    });
  }

  function storeModels(
    models: readonly ProviderModelInput[],
    provider: ProviderConnectionType = ConnectionTypes.ANTHROPIC,
  ): Promise<void> {
    return seedProviderModels(harness.handle, provider, models);
  }

  async function readRevision(): Promise<string> {
    const revision = await createInstanceSettingsStore(
      harness.handle,
    ).readRevision();
    return String(revision);
  }

  async function readStored(key: string): Promise<unknown> {
    const reading = await createInstanceSettingsStore(harness.handle).read();
    return reading.settings.get(key);
  }

  async function readCode(res: Response): Promise<unknown> {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) {
      return undefined;
    }
    return "code" in body ? body.code : undefined;
  }

  async function readWrongTries(): Promise<unknown[]> {
    const rows = await harness.raw(
      "select wrong_tries from settings_passphrase_lock",
    );
    return rows.map((row) => row["wrong_tries"]);
  }

  async function readAuditRows(): Promise<Record<string, unknown>[]> {
    return harness.raw(
      `select operation, outcome, metadata->>'setting' as setting,
              metadata->'old_value' as old_value,
              metadata->'new_value' as new_value,
              metadata->>'reason' as reason
         from audit_log
        where operation like 'set-%'
        order by id`,
    );
  }

  async function saveGenerator(
    app: ApiApp,
    value: unknown,
    options: {
      readonly passphrase?: string;
      readonly readRevision?: string;
    } = {},
  ): Promise<Response> {
    const revision = options.readRevision ?? (await readRevision());
    const request: Save = {
      cookie: await signInOperator(),
      body: { value, readRevision: revision },
    };
    return save(
      app,
      GENERATOR_PATH,
      options.passphrase === undefined
        ? request
        : { ...request, passphrase: options.passphrase },
    );
  }

  describe("saving the provider, model and effort", () => {
    it("stores the three as one row and answers the revision and value", async () => {
      await seedKey();
      await storeModels(CLAUDE_MODELS);
      const value = { ...OPUS, effort: "high" };

      const res = await saveGenerator(buildApp(), value);

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as GeneratorSavedResponse;
      expect(body).toEqual({ revision: await readRevision(), value });
      expect(await readStored(GENERATOR_KEY)).toEqual(value);
    });

    it("stores a provider with no model or effort as the provider alone", async () => {
      await seedKey();

      const res = await saveGenerator(buildApp(), { provider: "anthropic" });

      expect(res.status).toBe(200);
      expect(await readStored(GENERATOR_KEY)).toEqual({
        provider: "anthropic",
      });
    });

    it("refuses a sign-in older than 15 minutes and stores nothing", async () => {
      await seedKey();
      const cookie = await signInOperator();
      const later = buildApp({
        now: () => new Date(Date.now() + SIXTEEN_MINUTES_MS),
      });

      const res = await save(later, GENERATOR_PATH, {
        cookie,
        body: { value: OPUS, readRevision: "0" },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.SIGN_IN_TOO_OLD);
      expect(await readStored(GENERATOR_KEY)).toBeUndefined();
    });

    it("refuses a person who is no Operator", async () => {
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: { id: brandReviewerId(4100n), login: "cara" },
      });

      const res = await save(buildApp(), GENERATOR_PATH, {
        cookie,
        body: { value: OPUS, readRevision: "0" },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.OPERATOR_ONLY);
    });
  });

  describe("what the generator form refuses, in order", () => {
    it.each([
      { label: "no revision", body: { value: OPUS } },
      {
        label: "a field it does not know",
        body: { value: OPUS, readRevision: "0", x: 1 },
      },
      {
        label: "a provider it does not know",
        body: { value: { provider: "gemini" }, readRevision: "0" },
      },
      {
        label: "an effort it does not know",
        body: { value: { ...OPUS, effort: "max" }, readRevision: "0" },
      },
      {
        label: "a value field it does not know",
        body: { value: { ...OPUS, apiKeyEnv: "X" }, readRevision: "0" },
      },
    ])("answers 400 invalid-request for $label", async ({ body }) => {
      const res = await save(buildApp(), GENERATOR_PATH, {
        cookie: await signInOperator(),
        body,
      });

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it.each(["claude-code", "codex", "cursor"])(
      "refuses %s in the shipped image with 409 cli-providers-unavailable",
      async (provider) => {
        const res = await saveGenerator(buildImageApp(), { provider });

        expect(res.status).toBe(409);
        expect(await readCode(res)).toBe(
          ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE,
        );
        expect(await readStored(GENERATOR_KEY)).toBeUndefined();
      },
    );

    it.each([
      { label: "openai with no model", value: { provider: "openai" } },
      { label: "openrouter with no model", value: { provider: "openrouter" } },
      {
        label: "an empty model id",
        value: { provider: "anthropic", model: "" },
      },
      {
        label: "a bracketed cursor id",
        value: { provider: "cursor", model: "gpt-5[high]" },
      },
    ])("answers 400 generator-model-invalid for $label", async ({ value }) => {
      const res = await saveGenerator(buildApp(), value);

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.GENERATOR_MODEL_INVALID);
    });

    it("refuses a CLI provider in the image before judging its model", async () => {
      const res = await saveGenerator(buildImageApp(), {
        provider: "cursor",
        model: "gpt-5[high]",
      });

      expect(await readCode(res)).toBe(ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE);
    });

    it.each([
      { label: "no Connection", state: undefined },
      { label: "a pending Connection", state: ConnectionStates.PENDING },
      { label: "a rejected Connection", state: ConnectionStates.REJECTED },
      { label: "a retired Connection", state: ConnectionStates.RETIRED },
    ])(
      "answers 409 provider-not-connected for an API provider with $label",
      async ({ state }) => {
        if (state !== undefined) {
          await seedKey({ state });
        }

        const res = await saveGenerator(buildApp(), OPUS);

        expect(res.status).toBe(409);
        expect(await readCode(res)).toBe(ApiErrorCodes.PROVIDER_NOT_CONNECTED);
        expect(await readStored(GENERATOR_KEY)).toBeUndefined();
      },
    );

    it("takes a provider whose key in use is failing", async () => {
      await seedKey({ state: ConnectionStates.FAILING });

      const res = await saveGenerator(buildApp(), OPUS);

      expect(res.status).toBe(200);
    });

    it("answers 409 model-not-listed for a model off the stored list", async () => {
      await seedKey();
      await storeModels(CLAUDE_MODELS);

      const res = await saveGenerator(buildApp(), {
        provider: "anthropic",
        model: "claude-typed-1",
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(ApiErrorCodes.MODEL_NOT_LISTED);
    });

    it("takes any typed id for a provider with no stored list", async () => {
      await seedKey({ type: ConnectionTypes.OPENAI });

      const res = await saveGenerator(buildApp(), {
        provider: "openai",
        model: "gateway/any-model-1",
      });

      expect(res.status).toBe(200);
      expect(await readStored(GENERATOR_KEY)).toEqual({
        provider: "openai",
        model: "gateway/any-model-1",
      });
    });

    it("checks the list of the provider saved, not another's", async () => {
      await seedKey({ type: ConnectionTypes.OPENAI });
      await storeModels(CLAUDE_MODELS);

      const res = await saveGenerator(buildApp(), {
        provider: "openai",
        model: "gpt-5.2",
      });

      expect(res.status).toBe(200);
    });

    it("takes a CLI provider from a checkout with no Connection or list", async () => {
      const res = await saveGenerator(buildApp(), {
        provider: "codex",
        effort: "low",
      });

      expect(res.status).toBe(200);
      expect(await readStored(GENERATOR_KEY)).toEqual({
        provider: "codex",
        effort: "low",
      });
    });

    it("counts no passphrase try for a value it refuses", async () => {
      const res = await saveGenerator(
        buildGuardedApp(),
        { provider: "openai" },
        { passphrase: "guess" },
      );

      expect(await readCode(res)).toBe(ApiErrorCodes.GENERATOR_MODEL_INVALID);
      expect(await readWrongTries()).not.toContain(1);
    });

    it("counts no passphrase try for a provider with no key", async () => {
      const res = await saveGenerator(buildGuardedApp(), OPUS, {
        passphrase: "guess",
      });

      expect(await readCode(res)).toBe(ApiErrorCodes.PROVIDER_NOT_CONNECTED);
      expect(await readWrongTries()).not.toContain(1);
    });
  });

  describe("when the generator form needs the host passphrase", () => {
    beforeEach(async () => {
      await seedKey();
      await seedKey({ type: ConnectionTypes.OPENAI });
      await storeModels(CLAUDE_MODELS);
      await setTestSettingValue(harness.handle, GENERATOR_KEY, OPUS);
    });

    it.each([
      {
        label: "another provider",
        value: { provider: "openai", model: "gpt-5.2" },
      },
      {
        label: "another model",
        value: { provider: "anthropic", model: "claude-sonnet-5-5" },
      },
      { label: "no model", value: { provider: "anthropic" } },
    ])("asks a change to $label for it", async ({ value }) => {
      const res = await saveGenerator(buildGuardedApp(), value);

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
      expect(await readStored(GENERATOR_KEY)).toEqual(OPUS);
    });

    it("saves a change of model with the passphrase", async () => {
      const value = { provider: "anthropic", model: "claude-sonnet-5-5" };

      const res = await saveGenerator(buildGuardedApp(), value, {
        passphrase: PASSPHRASE,
      });

      expect(res.status).toBe(200);
      expect(await readStored(GENERATOR_KEY)).toEqual(value);
    });

    it("saves a change of effort alone with no passphrase", async () => {
      const res = await saveGenerator(buildGuardedApp(), {
        ...OPUS,
        effort: "low",
      });

      expect(res.status).toBe(200);
    });

    it("saves the choice unchanged with no passphrase", async () => {
      const res = await saveGenerator(buildGuardedApp(), OPUS);

      expect(res.status).toBe(200);
    });

    it("judges a change against the value now, not a revision from later", async () => {
      const res = await saveGenerator(
        buildGuardedApp(),
        { provider: "anthropic", model: "claude-sonnet-5-5" },
        { readRevision: "999999" },
      );

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED,
      );
    });

    it("judges against the zero-config provider when no row is stored", async () => {
      await harness.raw("delete from instance_setting where key = $1", [
        GENERATOR_KEY,
      ]);

      const res = await saveGenerator(buildGuardedApp(), {
        provider: "anthropic",
      });

      expect(res.status).toBe(200);
    });
  });

  describe("the generator form's stale check and audit row", () => {
    it("answers 409 when the generator changed after the Operator read it", async () => {
      await seedKey();
      const pageRead = await readRevision();
      await setTestSettingValue(harness.handle, GENERATOR_KEY, OPUS);

      const res = await saveGenerator(
        buildApp(),
        { ...OPUS, effort: "high" },
        { readRevision: pageRead },
      );

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
      expect(await readStored(GENERATOR_KEY)).toEqual(OPUS);
    });

    it("saves over a change to a knob since the Operator read", async () => {
      await seedKey();
      const pageRead = await readRevision();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.DETAIL_CONCURRENCY,
        4,
      );

      const res = await saveGenerator(buildApp(), OPUS, {
        readRevision: pageRead,
      });

      expect(res.status).toBe(200);
    });

    it("records the old and new provider on the audit row", async () => {
      await seedKey({ type: ConnectionTypes.OPENAI });

      await saveGenerator(buildApp(), { provider: "openai", model: "gpt-5.2" });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-generator",
          outcome: "ok",
          setting: GENERATOR_KEY,
          old_value: "anthropic",
          new_value: "openai",
          reason: null,
        },
      ]);
    });

    it("records unreadable as the old provider of a row that does not parse", async () => {
      await seedKey({ type: ConnectionTypes.OPENAI });
      await setTestSettingValue(harness.handle, GENERATOR_KEY, {
        provider: "anthropic",
        apiKeyEnv: "NOT_A_STORED_FIELD",
      });

      await saveGenerator(buildApp(), { provider: "openai", model: "gpt-5.2" });

      expect(await readAuditRows()).toEqual([
        expect.objectContaining({
          outcome: "ok",
          old_value: "unreadable",
          new_value: "openai",
        }),
      ]);
    });
  });

  it("repairs a row that does not parse with a save of the default provider", async () => {
    await seedKey();
    await setTestSettingValue(harness.handle, GENERATOR_KEY, {
      provider: "anthropic",
      apiKeyEnv: "NOT_A_STORED_FIELD",
    });

    const res = await saveGenerator(buildApp(), { provider: "anthropic" });

    expect(res.status).toBe(200);
    expect(await readStored(GENERATOR_KEY)).toEqual({ provider: "anthropic" });
    const reading = await createInstanceSettingsStore(harness.handle).read();
    const stored = readGeneratorSettings(reading.settings);
    expect(refuseUnreadableGeneratorRow(stored)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  describe("saving a knob", () => {
    it.each([
      {
        key: InstanceConfigKeys.FULL_REGENERATION,
        value: FullRegenerations.ON_MODEL_SWAP,
      },
      { key: InstanceConfigKeys.DETAIL_CONCURRENCY, value: 3 },
      { key: InstanceConfigKeys.HUGE_SPAN_RATIO, value: 1 },
      { key: InstanceConfigKeys.REVISION_NARRATIVE, value: false },
      { key: InstanceConfigKeys.FORCE_MULTI_CALL, value: true },
      { key: InstanceConfigKeys.HARD_TIMEOUT, value: 600_000 },
      { key: InstanceConfigKeys.INACTIVITY_TIMEOUT, value: 90_000 },
      { key: InstanceConfigKeys.KILL_GRACE, value: 5_000 },
    ])(
      "stores $key and answers the revision and value",
      async ({ key, value }) => {
        const res = await save(buildApp(), `${ROOT}/${key}`, {
          cookie: await signInOperator(),
          body: { value, readRevision: "0" },
        });

        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
        const body = (await res.json()) as GeneratorKnobSavedResponse<
          typeof value
        >;
        expect(body).toEqual({ revision: await readRevision(), value });
        expect(await readStored(key)).toBe(value);
      },
    );

    it("stores null as not set, so the default applies", async () => {
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.DETAIL_CONCURRENCY,
        4,
      );

      const res = await save(
        buildApp(),
        `${ROOT}/${InstanceConfigKeys.DETAIL_CONCURRENCY}`,
        {
          cookie: await signInOperator(),
          body: { value: null, readRevision: await readRevision() },
        },
      );

      expect(res.status).toBe(200);
      expect(
        await readStored(InstanceConfigKeys.DETAIL_CONCURRENCY),
      ).toBeNull();
    });

    it.each([
      {
        key: InstanceConfigKeys.DETAIL_CONCURRENCY,
        value: 0,
        code: ApiErrorCodes.DETAIL_CONCURRENCY_INVALID,
      },
      {
        key: InstanceConfigKeys.DETAIL_CONCURRENCY,
        value: 2.5,
        code: ApiErrorCodes.DETAIL_CONCURRENCY_INVALID,
      },
      {
        key: InstanceConfigKeys.DETAIL_CONCURRENCY,
        value: "8",
        code: ApiErrorCodes.DETAIL_CONCURRENCY_INVALID,
      },
      {
        key: InstanceConfigKeys.HUGE_SPAN_RATIO,
        value: 0,
        code: ApiErrorCodes.HUGE_SPAN_RATIO_INVALID,
      },
      {
        key: InstanceConfigKeys.HUGE_SPAN_RATIO,
        value: 1.5,
        code: ApiErrorCodes.HUGE_SPAN_RATIO_INVALID,
      },
      {
        key: InstanceConfigKeys.HARD_TIMEOUT,
        value: 0,
        code: ApiErrorCodes.GENERATOR_TIMEOUT_INVALID,
      },
      {
        key: InstanceConfigKeys.KILL_GRACE,
        value: 1.5,
        code: ApiErrorCodes.GENERATOR_TIMEOUT_INVALID,
      },
      {
        key: InstanceConfigKeys.HARD_TIMEOUT,
        value: 2_147_483_648,
        code: ApiErrorCodes.GENERATOR_TIMEOUT_INVALID,
      },
      {
        key: InstanceConfigKeys.FULL_REGENERATION,
        value: "sometimes",
        code: ApiErrorCodes.INVALID_REQUEST,
      },
      {
        key: InstanceConfigKeys.REVISION_NARRATIVE,
        value: "yes",
        code: ApiErrorCodes.INVALID_REQUEST,
      },
      {
        key: InstanceConfigKeys.FORCE_MULTI_CALL,
        value: 1,
        code: ApiErrorCodes.INVALID_REQUEST,
      },
    ])(
      "answers 400 $code for $key set to $value",
      async ({ key, value, code }) => {
        const res = await save(buildApp(), `${ROOT}/${key}`, {
          cookie: await signInOperator(),
          body: { value, readRevision: "0" },
        });

        expect(res.status).toBe(400);
        expect(await readCode(res)).toBe(code);
        expect(await readStored(key)).toBeUndefined();
      },
    );

    it("answers 400 invalid-request for a body with no revision", async () => {
      const res = await save(
        buildApp(),
        `${ROOT}/${InstanceConfigKeys.HUGE_SPAN_RATIO}`,
        { cookie: await signInOperator(), body: { value: 0.5 } },
      );

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it("never asks for the passphrase", async () => {
      const res = await save(
        buildGuardedApp(),
        `${ROOT}/${InstanceConfigKeys.FORCE_MULTI_CALL}`,
        {
          cookie: await signInOperator(),
          body: { value: true, readRevision: "0" },
        },
      );

      expect(res.status).toBe(200);
    });

    it("answers 409 when the knob changed after the Operator read it", async () => {
      const pageRead = await readRevision();
      await setTestSettingValue(
        harness.handle,
        InstanceConfigKeys.HUGE_SPAN_RATIO,
        0.4,
      );

      const res = await save(
        buildApp(),
        `${ROOT}/${InstanceConfigKeys.HUGE_SPAN_RATIO}`,
        {
          cookie: await signInOperator(),
          body: { value: 0.5, readRevision: pageRead },
        },
      );

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.SETTING_CHANGED_SINCE_READ,
      );
    });

    it("records old and new values, with tokens for not set and on or off", async () => {
      const app = buildApp();
      const cookie = await signInOperator();

      await save(app, `${ROOT}/${InstanceConfigKeys.DETAIL_CONCURRENCY}`, {
        cookie,
        body: { value: 4, readRevision: await readRevision() },
      });
      await save(app, `${ROOT}/${InstanceConfigKeys.REVISION_NARRATIVE}`, {
        cookie,
        body: { value: false, readRevision: await readRevision() },
      });
      await save(app, `${ROOT}/${InstanceConfigKeys.DETAIL_CONCURRENCY}`, {
        cookie,
        body: { value: null, readRevision: await readRevision() },
      });

      expect(await readAuditRows()).toEqual([
        {
          operation: "set-detail-concurrency",
          outcome: "ok",
          setting: InstanceConfigKeys.DETAIL_CONCURRENCY,
          old_value: "default",
          new_value: 4,
          reason: null,
        },
        {
          operation: "set-revision-narrative",
          outcome: "ok",
          setting: InstanceConfigKeys.REVISION_NARRATIVE,
          old_value: "default",
          new_value: "off",
          reason: null,
        },
        {
          operation: "set-detail-concurrency",
          outcome: "ok",
          setting: InstanceConfigKeys.DETAIL_CONCURRENCY,
          old_value: 4,
          new_value: "default",
          reason: null,
        },
      ]);
    });
  });

  describe("the CLI timers in the shipped image", () => {
    it.each([
      InstanceConfigKeys.HARD_TIMEOUT,
      InstanceConfigKeys.INACTIVITY_TIMEOUT,
      InstanceConfigKeys.KILL_GRACE,
    ])("refuses %s with 409 cli-providers-unavailable", async (key) => {
      const res = await save(buildImageApp(), `${ROOT}/${key}`, {
        cookie: await signInOperator(),
        body: { value: 60_000, readRevision: "0" },
      });

      expect(res.status).toBe(409);
      expect(await readCode(res)).toBe(ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE);
      expect(await readStored(key)).toBeUndefined();
    });

    it("refuses a timer before judging its value", async () => {
      const res = await save(
        buildImageApp(),
        `${ROOT}/${InstanceConfigKeys.HARD_TIMEOUT}`,
        {
          cookie: await signInOperator(),
          body: { value: 0, readRevision: "0" },
        },
      );

      expect(await readCode(res)).toBe(ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE);
    });

    it("still saves a knob every provider reads", async () => {
      const res = await save(
        buildImageApp(),
        `${ROOT}/${InstanceConfigKeys.FULL_REGENERATION}`,
        {
          cookie: await signInOperator(),
          body: { value: "always", readRevision: "0" },
        },
      );

      expect(res.status).toBe(200);
    });
  });
});
