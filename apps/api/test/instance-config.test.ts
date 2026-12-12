// GET /api/instance-config over PGlite: every Instance config key, its value
// in effect and where it lives, for the Instance's Operators only.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiErrorCodes, type InstanceConfigView } from "contract";
import {
  loadInstanceConfig,
  type LoadedInstanceConfig,
} from "generators/instance-config";
import {
  GENERATOR_SETTING_KEY,
  listRunnableProviders,
} from "generators/generator-settings";
import {
  createInstanceSettingsStore,
  ENV_KEYS_READ_SETTING_KEY,
  SettingChangeKinds,
  type ConnectionSummary,
  type KeyProvider,
  formatJiraCredential,
} from "persistence";
import {
  seedConnection,
  setTestDailyCap,
  setTestDraftDebounce,
  setTestSettingValue,
  type SeedConnectionInput,
} from "persistence/testing";
import {
  AccessLevels,
  ConfigValueTypes,
  ConnectionStates,
  ConnectionTypes,
  InstanceConfigKeys,
  KeyLocations,
  DailyCaps,
  Runtimes,
  type InstanceConfigKey,
  type Mutable,
} from "types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import {
  createFixedAllowedAccess,
  type AllowedAccess,
} from "../src/instance-settings/allowed-access";
import { openInstanceSettings } from "../src/instance-settings/first-boot";
import {
  createSettingsPassphrase,
  type SettingsPassphrase,
} from "../src/instance-settings/settings-passphrase";
import { testLogger } from "./logging";
import {
  KEY_REF,
  REVIEWER_ID,
  SECRET,
  buildAuthDeps,
  buildOperatorToken,
  createKeyProvider,
} from "./fixtures";
import { UNUSED_INSTALLATION_DEPS } from "./reviewer-github";
import { seedApiToken, seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const PATH = "/api/instance-config";
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const PLANTED = "PLANTED";

const ANTHROPIC_SECRETS_FILE = [
  "generator:",
  "  provider: anthropic",
  `  apiKeyEnv: sk-ant-api03-${PLANTED}KEYVALUE`,
  `  baseUrl: https://gateway-user:${PLANTED}PASSWORD@gateway.example.com/root?token=${PLANTED}QUERY#${PLANTED}HASH`,
  "updateCheck:",
  `  url: https://mirror-user:${PLANTED}MIRRORPASS@mirror.example.com/manifest.json?sig=${PLANTED}SIG`,
  "x-secrets:",
  `  token: ${PLANTED}EXTENSION`,
].join("\n");

const HARNESS_FILE = [
  "generator:",
  "  provider: claude-code",
  "  model: claude-sonnet-5-5",
  "  command: /opt/bin/claude",
  "  effort: high",
  "  detailConcurrency: 3",
  "  timeouts:",
  "    hardMs: 900000",
].join("\n");

const OPENROUTER_SECRETS_FILE = [
  "generator:",
  "  provider: openrouter",
  "  model: anthropic/claude-opus-4.8",
  `  apiKeyEnv: or-${PLANTED}-KEY`,
  "  providerRouting:",
  `    order: [${PLANTED}ROUTINGVALUE]`,
  `    "sk-${PLANTED} routing key": yes`,
  `  referer: https://ref-user:${PLANTED}REFPASS@acme.dev/app?k=${PLANTED}REFQUERY`,
  "contextSources:",
  "  - type: notion",
  "  - type: jira",
  "    site: acme.atlassian.net",
  "    tokenEnv: ACME_JIRA_TOKEN",
].join("\n");

describe("GET /api/instance-config", () => {
  const harness = registerSharedPglite();
  const tempDirs: string[] = [];
  let kp: KeyProvider;

  beforeEach(() => {
    kp = createKeyProvider();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function loadFile(contents: string): LoadedInstanceConfig {
    const dir = mkdtempSync(join(tmpdir(), "mergebrief-api-instance-config-"));
    tempDirs.push(dir);
    const path = join(dir, "mergebrief.config.yaml");
    writeFileSync(path, contents);
    const loaded = loadInstanceConfig(path);
    if (!loaded.ok) {
      throw new Error(loaded.error.issues.join("; "));
    }
    return loaded.value;
  }

  function buildApp(
    instanceConfig?: LoadedInstanceConfig,
    operatorIds: ReadonlySet<bigint> = OPERATOR_IDS,
    allowed?: AllowedAccess,
    settingsPassphrase?: SettingsPassphrase,
    providerKeyVariables?: ReadonlySet<string>,
  ): ApiApp {
    const deps: Mutable<AppDeps> = {
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildAuthDeps(kp),
      operatorIds,
      operatorToken: buildOperatorToken(`ghp_${PLANTED}OPERATORTOKEN`),
      ...UNUSED_INSTALLATION_DEPS,
    };
    if (instanceConfig !== undefined) {
      deps.instanceConfig = instanceConfig;
    }
    if (allowed !== undefined) {
      deps.allowedAccess = createFixedAllowedAccess(allowed);
    }
    if (settingsPassphrase !== undefined) {
      deps.settingsPassphrase = settingsPassphrase;
    }
    if (providerKeyVariables !== undefined) {
      deps.providerKeyVariables = providerKeyVariables;
    }
    return createApp(deps);
  }

  /** The app as the shipped image serves it, over the zero-config defaults. */
  function buildImageApp(): ApiApp {
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildAuthDeps(kp),
      operatorIds: OPERATOR_IDS,
      generatorProviders: listRunnableProviders(Runtimes.COMPOSE_WORKER),
      ...UNUSED_INSTALLATION_DEPS,
    });
  }

  /** The app over `contents` after its first boot copied the file into the settings; `setVariables` are the provider key variables its environment sets. */
  async function bootApp(
    contents: string,
    setVariables?: ReadonlySet<string>,
  ): Promise<ApiApp> {
    const config = loadFile(contents);
    await openInstanceSettings(harness.handle, config, testLogger());
    return buildApp(config, OPERATOR_IDS, undefined, undefined, setVariables);
  }

  function seedProviderConnection(
    overrides: Partial<SeedConnectionInput> = {},
  ): Promise<ConnectionSummary> {
    return seedConnection(harness.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.ACTIVE,
      secret: `sk-ant-api03-${PLANTED}CONNECTIONKEY`,
      keyProvider: kp,
      keyRef: KEY_REF,
      ...overrides,
    });
  }

  /** What the worker records once it read a provider's key variable for the last time. */
  async function markKeyVariableRead(type: string): Promise<void> {
    const store = createInstanceSettingsStore(harness.handle);
    const reading = await store.read();
    const saved = await store.save({
      change: {
        kind: SettingChangeKinds.ADD_ENTRY,
        listKey: ENV_KEYS_READ_SETTING_KEY,
        entryKey: type,
        value: null,
      },
      readRevision: reading.revision,
    });
    expect(saved.ok).toBe(true);
  }

  async function readAsCookie(app: ApiApp): Promise<Response> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return app.request(PATH, {
      headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
    });
  }

  async function readView(app: ApiApp): Promise<InstanceConfigView> {
    const res = await readAsCookie(app);
    expect(res.status).toBe(200);
    return (await res.json()) as InstanceConfigView;
  }

  function findKey(view: InstanceConfigView, key: InstanceConfigKey) {
    return view.keys.find((entry) => entry.key === key);
  }

  it("answers an Operator every key, uncached", async () => {
    const res = await readAsCookie(buildApp());

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const view = (await res.json()) as InstanceConfigView;
    expect(findKey(view, InstanceConfigKeys.DAILY_CAP)).toBeDefined();
    expect(findKey(view, InstanceConfigKeys.ATTACHMENT_FILES)).toBeDefined();
  });

  it("marks every file key as the default on a zero-config Instance", async () => {
    const view = await readView(buildApp());

    expect(findKey(view, InstanceConfigKeys.DAILY_CAP)).toEqual({
      key: InstanceConfigKeys.DAILY_CAP,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 300 },
    });
    expect(findKey(view, InstanceConfigKeys.PROVIDER)).toEqual({
      key: InstanceConfigKeys.PROVIDER,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "anthropic" },
    });
    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.DEFAULT,
      value: { type: ConfigValueTypes.VARIABLE, variable: "ANTHROPIC_API_KEY" },
    });
    expect(findKey(view, InstanceConfigKeys.URL_FALLBACK_TOKEN)).toEqual({
      key: InstanceConfigKeys.URL_FALLBACK_TOKEN,
      livesIn: KeyLocations.DEFAULT,
      value: {
        type: ConfigValueTypes.VARIABLE,
        variable: "MERGEBRIEF_URL_FALLBACK_TOKEN",
      },
    });
    const elsewhere = view.keys.filter(
      (entry) => entry.livesIn !== KeyLocations.DEFAULT,
    );
    expect(elsewhere.map((entry) => entry.key)).toEqual([
      InstanceConfigKeys.DAILY_CAP,
      InstanceConfigKeys.UPDATE_CHECK,
      InstanceConfigKeys.ALLOWED_USERS,
      InstanceConfigKeys.ALLOWED_ACCOUNTS,
      InstanceConfigKeys.SETTINGS_PASSPHRASE,
      InstanceConfigKeys.PROVIDER,
      InstanceConfigKeys.MODEL,
      InstanceConfigKeys.EFFORT,
      InstanceConfigKeys.FULL_REGENERATION,
      InstanceConfigKeys.HARD_TIMEOUT,
      InstanceConfigKeys.INACTIVITY_TIMEOUT,
      InstanceConfigKeys.KILL_GRACE,
      InstanceConfigKeys.DETAIL_CONCURRENCY,
      InstanceConfigKeys.HUGE_SPAN_RATIO,
      InstanceConfigKeys.REVISION_NARRATIVE,
      InstanceConfigKeys.FORCE_MULTI_CALL,
      InstanceConfigKeys.TRIGGER_CONDITIONS,
      InstanceConfigKeys.DRAFT_DEBOUNCE,
      InstanceConfigKeys.JIRA_LINK_HOSTS,
      InstanceConfigKeys.TRACKERS,
      InstanceConfigKeys.LINK_FETCH_MODE,
      InstanceConfigKeys.LINK_FETCH_HOSTS,
      InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
      InstanceConfigKeys.ATTACHMENT_FILES,
      InstanceConfigKeys.ATTACHMENT_MEGABYTES,
      InstanceConfigKeys.ATTACHMENT_WINDOW,
      InstanceConfigKeys.MEDIA_MAX_MEGABYTES,
      InstanceConfigKeys.PULL_REQUEST_RETENTION,
      InstanceConfigKeys.AUDIT_RETENTION,
    ]);
  });

  it("answers moved generator keys as the database's, with their leftovers", async () => {
    const view = await readView(await bootApp(HARNESS_FILE));

    expect(findKey(view, InstanceConfigKeys.EFFORT)).toEqual({
      key: InstanceConfigKeys.EFFORT,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "high" },
      leftover: "generator.effort",
    });
    expect(findKey(view, InstanceConfigKeys.DETAIL_CONCURRENCY)).toEqual({
      key: InstanceConfigKeys.DETAIL_CONCURRENCY,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 3 },
      leftover: "generator.detailConcurrency",
    });
    expect(findKey(view, InstanceConfigKeys.HARD_TIMEOUT)).toEqual({
      key: InstanceConfigKeys.HARD_TIMEOUT,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 900_000 },
      leftover: "generator.timeouts.hardMs",
    });
    for (const key of [
      InstanceConfigKeys.FULL_REGENERATION,
      InstanceConfigKeys.HUGE_SPAN_RATIO,
      InstanceConfigKeys.REVISION_NARRATIVE,
      InstanceConfigKeys.FORCE_MULTI_CALL,
      InstanceConfigKeys.INACTIVITY_TIMEOUT,
      InstanceConfigKeys.KILL_GRACE,
    ]) {
      expect(findKey(view, key)).toEqual({
        key,
        livesIn: KeyLocations.DATABASE,
      });
    }
  });

  it("answers the provider and model as the database's with no leftover", async () => {
    const view = await readView(await bootApp(HARNESS_FILE));

    expect(findKey(view, InstanceConfigKeys.PROVIDER)).toEqual({
      key: InstanceConfigKeys.PROVIDER,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "claude-code" },
    });
    expect(findKey(view, InstanceConfigKeys.MODEL)).toEqual({
      key: InstanceConfigKeys.MODEL,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "claude-sonnet-5-5" },
    });
  });

  it("answers no provider or model value while their row does not parse", async () => {
    const app = await bootApp(HARNESS_FILE);
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, {
      provider: "claude-code",
      apiKeyEnv: "NOT_A_STORED_FIELD",
    });

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.PROVIDER)).toEqual({
      key: InstanceConfigKeys.PROVIDER,
      livesIn: KeyLocations.DATABASE,
    });
    expect(findKey(view, InstanceConfigKeys.MODEL)).toEqual({
      key: InstanceConfigKeys.MODEL,
      livesIn: KeyLocations.DATABASE,
    });
  });

  it("answers the zero-config provider and no model while no row is stored", async () => {
    const app = await bootApp(HARNESS_FILE);
    await harness.raw("delete from instance_setting where key = $1", [
      GENERATOR_SETTING_KEY,
    ]);

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.PROVIDER)).toEqual({
      key: InstanceConfigKeys.PROVIDER,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "anthropic" },
    });
    expect(findKey(view, InstanceConfigKeys.MODEL)).toEqual({
      key: InstanceConfigKeys.MODEL,
      livesIn: KeyLocations.DATABASE,
    });
  });

  it("keeps a key only the file holds as the file's", async () => {
    const view = await readView(await bootApp(HARNESS_FILE));

    expect(findKey(view, InstanceConfigKeys.COMMAND)).toEqual({
      key: InstanceConfigKeys.COMMAND,
      livesIn: KeyLocations.FILE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "/opt/bin/claude" },
    });
  });

  it("shows the database's generator values when the file disagrees", async () => {
    await bootApp(HARNESS_FILE);
    const edited = loadFile(
      [
        "generator:",
        "  provider: claude-code",
        "  model: claude-opus-5-5",
        "  effort: low",
        "  timeouts:",
        "    hardMs: 1000",
      ].join("\n"),
    );

    const view = await readView(buildApp(edited));

    expect(findKey(view, InstanceConfigKeys.MODEL)).toMatchObject({
      livesIn: KeyLocations.DATABASE,
      value: { scalar: "claude-sonnet-5-5" },
    });
    expect(findKey(view, InstanceConfigKeys.MODEL)).not.toHaveProperty(
      "leftover",
    );
    expect(findKey(view, InstanceConfigKeys.PROVIDER)).not.toHaveProperty(
      "leftover",
    );
    expect(findKey(view, InstanceConfigKeys.EFFORT)).toEqual({
      key: InstanceConfigKeys.EFFORT,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "high" },
      leftover: "generator.effort",
    });
    expect(findKey(view, InstanceConfigKeys.HARD_TIMEOUT)).toMatchObject({
      value: { scalar: 900_000 },
      leftover: "generator.timeouts.hardMs",
    });
    expect(
      findKey(view, InstanceConfigKeys.DETAIL_CONCURRENCY),
    ).not.toHaveProperty("leftover");
  });

  it("lists the stored provider's rows over another provider's file block", async () => {
    const app = await bootApp(
      [
        "generator:",
        "  provider: anthropic",
        "  apiKeyEnv: ACME_ANTHROPIC_KEY",
        "  baseUrl: https://gateway.example.com",
      ].join("\n"),
    );
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, {
      provider: "openai",
      model: "gpt-5.2",
    });

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.PROVIDER)).toMatchObject({
      value: { scalar: "openai" },
    });
    expect(findKey(view, InstanceConfigKeys.PROVIDER)).not.toHaveProperty(
      "leftover",
    );
    expect(findKey(view, InstanceConfigKeys.BASE_URL)).toEqual({
      key: InstanceConfigKeys.BASE_URL,
      livesIn: KeyLocations.DEFAULT,
    });
    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.DEFAULT,
      value: { type: ConfigValueTypes.VARIABLE, variable: "ANTHROPIC_API_KEY" },
    });
    expect(findKey(view, InstanceConfigKeys.OPENAI_KEY)).toEqual({
      key: InstanceConfigKeys.OPENAI_KEY,
      livesIn: KeyLocations.DEFAULT,
      value: { type: ConfigValueTypes.VARIABLE, variable: "OPENAI_API_KEY" },
    });
  });

  it("lists a stored harness provider's rows over an API provider's file", async () => {
    const app = await bootApp("generator:\n  provider: anthropic\n");
    await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, {
      provider: "codex",
    });

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.COMMAND)).toEqual({
      key: InstanceConfigKeys.COMMAND,
      livesIn: KeyLocations.DEFAULT,
      value: { type: ConfigValueTypes.SCALAR, scalar: "codex" },
    });
    expect(findKey(view, InstanceConfigKeys.HARD_TIMEOUT)).toEqual({
      key: InstanceConfigKeys.HARD_TIMEOUT,
      livesIn: KeyLocations.DATABASE,
    });
    expect(findKey(view, InstanceConfigKeys.BASE_URL)).toBeUndefined();
  });

  it("answers the allowed lists from the settings, as the database's", async () => {
    const app = buildApp(undefined, OPERATOR_IDS, {
      users: new Set([4200n, 4100n]),
      accounts: new Set(),
    });

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.ALLOWED_USERS)).toEqual({
      key: InstanceConfigKeys.ALLOWED_USERS,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.LIST, items: ["4100", "4200"] },
    });
    expect(findKey(view, InstanceConfigKeys.ALLOWED_ACCOUNTS)).toEqual({
      key: InstanceConfigKeys.ALLOWED_ACCOUNTS,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.LIST, items: [] },
    });
  });

  it("says the host passphrase is off when the environment sets none", async () => {
    const view = await readView(buildApp());

    expect(findKey(view, InstanceConfigKeys.SETTINGS_PASSPHRASE)).toEqual({
      key: InstanceConfigKeys.SETTINGS_PASSPHRASE,
      livesIn: KeyLocations.ENVIRONMENT,
      value: { type: ConfigValueTypes.SCALAR, scalar: false },
    });
  });

  it("says the host passphrase is on and sends nothing of it", async () => {
    const passphrase = `${PLANTED}PASSPHRASE`;
    const app = buildApp(
      undefined,
      OPERATOR_IDS,
      undefined,
      createSettingsPassphrase(passphrase),
    );

    const res = await readAsCookie(app);

    const text = await res.text();
    expect(text).not.toContain(PLANTED);
    const view = JSON.parse(text) as InstanceConfigView;
    expect(findKey(view, InstanceConfigKeys.SETTINGS_PASSPHRASE)).toEqual({
      key: InstanceConfigKeys.SETTINGS_PASSPHRASE,
      livesIn: KeyLocations.ENVIRONMENT,
      value: { type: ConfigValueTypes.SCALAR, scalar: true },
    });
  });

  it("names the file's leftover line and shows the database's value", async () => {
    const config = loadFile(["allowed:", "  users: [777]"].join("\n"));
    const app = buildApp(config, OPERATOR_IDS, {
      users: new Set([4100n]),
      accounts: new Set(),
    });

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.ALLOWED_USERS)).toEqual({
      key: InstanceConfigKeys.ALLOWED_USERS,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.LIST, items: ["4100"] },
      leftover: "allowed.users",
    });
    expect(
      findKey(view, InstanceConfigKeys.ALLOWED_ACCOUNTS),
    ).not.toHaveProperty("leftover");
  });

  it("answers the cap and draft wait as the database's, naming leftovers", async () => {
    const config = loadFile(
      [
        "spend:",
        "  maxGenerationsPerDay: 50",
        "drafts:",
        "  debounceSeconds: 120",
      ].join("\n"),
    );
    await setTestDailyCap(harness.handle, 25);
    await setTestDraftDebounce(harness.handle, 60);

    const view = await readView(buildApp(config));

    expect(findKey(view, InstanceConfigKeys.DAILY_CAP)).toEqual({
      key: InstanceConfigKeys.DAILY_CAP,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 25 },
      leftover: "spend.maxGenerationsPerDay",
    });
    expect(findKey(view, InstanceConfigKeys.DRAFT_DEBOUNCE)).toEqual({
      key: InstanceConfigKeys.DRAFT_DEBOUNCE,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 60 },
      leftover: "drafts.debounceSeconds",
    });
  });

  it("answers the revision its daily cap and draft wait were read at", async () => {
    const before = await readView(buildApp());
    await setTestDailyCap(harness.handle, 25);

    const after = await readView(buildApp());

    expect(before.revision).toBe("0");
    expect(BigInt(after.revision)).toBeGreaterThan(0n);
  });

  it("answers unlimited and an unset draft wait from the database", async () => {
    await setTestDailyCap(harness.handle, DailyCaps.UNLIMITED);
    await setTestDraftDebounce(harness.handle, null);

    const view = await readView(buildApp());

    expect(findKey(view, InstanceConfigKeys.DAILY_CAP)).toEqual({
      key: InstanceConfigKeys.DAILY_CAP,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: DailyCaps.UNLIMITED },
    });
    expect(findKey(view, InstanceConfigKeys.DRAFT_DEBOUNCE)).toEqual({
      key: InstanceConfigKeys.DRAFT_DEBOUNCE,
      livesIn: KeyLocations.DATABASE,
    });
  });

  it("answers trigger conditions as the database's, naming the leftover", async () => {
    const config = loadFile(
      ["triggerConditions:", "  labels: [from-file]"].join("\n"),
    );
    await setTestSettingValue(
      harness.handle,
      InstanceConfigKeys.TRIGGER_CONDITIONS,
      {
        readyForReview: "on",
        any: { labels: ["ready"], baseBranches: ["main"] },
      },
    );

    const view = await readView(buildApp(config));

    expect(findKey(view, InstanceConfigKeys.TRIGGER_CONDITIONS)).toEqual({
      key: InstanceConfigKeys.TRIGGER_CONDITIONS,
      livesIn: KeyLocations.DATABASE,
      value: {
        type: ConfigValueTypes.LIST,
        items: [
          "readyForReview: on",
          "any.labels: [ready]",
          "any.baseBranches: [main]",
        ],
      },
      leftover: "triggerConditions",
    });
  });

  it("answers link fetching as the database's, naming each leftover line", async () => {
    const config = loadFile(
      [
        "linkFetch:",
        "  mode: allowlist",
        "  hosts: [from-file.example.com]",
        "  maxTotalChars: 5000",
      ].join("\n"),
    );
    const store = createInstanceSettingsStore(harness.handle);
    const saved = await store.saveChanges({
      changes: [
        {
          kind: SettingChangeKinds.SET_VALUE,
          key: InstanceConfigKeys.LINK_FETCH_MODE,
          value: "allowlist",
        },
        {
          kind: SettingChangeKinds.SET_VALUE,
          key: InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
          value: 9000,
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

    const view = await readView(buildApp(config));

    expect(findKey(view, InstanceConfigKeys.LINK_FETCH_MODE)).toEqual({
      key: InstanceConfigKeys.LINK_FETCH_MODE,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "allowlist" },
      leftover: "linkFetch.mode",
    });
    expect(findKey(view, InstanceConfigKeys.LINK_FETCH_HOSTS)).toEqual({
      key: InstanceConfigKeys.LINK_FETCH_HOSTS,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.LIST, items: ["docs.example.com"] },
      leftover: "linkFetch.hosts",
    });
    expect(findKey(view, InstanceConfigKeys.LINK_FETCH_MAX_CHARS)).toEqual({
      key: InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 9000 },
      leftover: "linkFetch.maxTotalChars",
    });
  });

  it("answers a stored link fetching mode that does not parse as off", async () => {
    await setTestSettingValue(
      harness.handle,
      InstanceConfigKeys.LINK_FETCH_MODE,
      "everything",
    );

    const view = await readView(buildApp());

    expect(findKey(view, InstanceConfigKeys.LINK_FETCH_MODE)).toEqual({
      key: InstanceConfigKeys.LINK_FETCH_MODE,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "off" },
    });
  });

  it("answers no trigger conditions stored as the database's, no value", async () => {
    const view = await readView(buildApp());

    expect(findKey(view, InstanceConfigKeys.TRIGGER_CONDITIONS)).toEqual({
      key: InstanceConfigKeys.TRIGGER_CONDITIONS,
      livesIn: KeyLocations.DATABASE,
    });
  });

  it("names the file as where each key the file sets lives", async () => {
    const config = loadFile(
      [
        "operators: [101, 202]",
        "spend:",
        "  maxGenerationsPerDay: 50",
        "drafts:",
        "  debounceSeconds: 120",
        "retention:",
        "  auditDays: 90",
      ].join("\n"),
    );

    const view = await readView(buildApp(config));

    expect(findKey(view, InstanceConfigKeys.OPERATORS)).toEqual({
      key: InstanceConfigKeys.OPERATORS,
      livesIn: KeyLocations.FILE,
      value: { type: ConfigValueTypes.LIST, items: ["101", "202"] },
    });
    expect(findKey(view, InstanceConfigKeys.AUDIT_RETENTION)).toEqual({
      key: InstanceConfigKeys.AUDIT_RETENTION,
      livesIn: KeyLocations.DATABASE,
      leftover: "retention.auditDays",
    });
    expect(findKey(view, InstanceConfigKeys.PULL_REQUEST_RETENTION)).toEqual({
      key: InstanceConfigKeys.PULL_REQUEST_RETENTION,
      livesIn: KeyLocations.DATABASE,
    });
  });

  it("answers the attachment, retention and update check rows as stored", async () => {
    const app = await bootApp(
      [
        "attachments:",
        "  quotaFiles: 4",
        "retention:",
        "  pullRequestDays: 14",
        "updateCheck:",
        "  enabled: false",
      ].join("\n"),
    );
    await setTestSettingValue(
      harness.handle,
      InstanceConfigKeys.AUDIT_RETENTION,
      365,
    );

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.ATTACHMENT_FILES)).toEqual({
      key: InstanceConfigKeys.ATTACHMENT_FILES,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 4 },
      leftover: "attachments.quotaFiles",
    });
    expect(findKey(view, InstanceConfigKeys.MEDIA_MAX_MEGABYTES)).toEqual({
      key: InstanceConfigKeys.MEDIA_MAX_MEGABYTES,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 100 },
    });
    expect(findKey(view, InstanceConfigKeys.PULL_REQUEST_RETENTION)).toEqual({
      key: InstanceConfigKeys.PULL_REQUEST_RETENTION,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 14 },
      leftover: "retention.pullRequestDays",
    });
    expect(findKey(view, InstanceConfigKeys.AUDIT_RETENTION)).toEqual({
      key: InstanceConfigKeys.AUDIT_RETENTION,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: 365 },
    });
    expect(findKey(view, InstanceConfigKeys.UPDATE_CHECK)).toEqual({
      key: InstanceConfigKeys.UPDATE_CHECK,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: false },
      leftover: "updateCheck.enabled",
    });
  });

  const ACME_KEY_FILE = [
    "generator:",
    "  provider: anthropic",
    "  apiKeyEnv: ACME_ANTHROPIC_KEY",
  ].join("\n");

  it("answers a provider key its Connection holds as the database's", async () => {
    await seedProviderConnection();
    const app = await bootApp(ACME_KEY_FILE);

    const res = await readAsCookie(app);

    const body = await res.text();
    const view = JSON.parse(body) as InstanceConfigView;
    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.WITHHELD },
      leftover: "generator.apiKeyEnv",
    });
    expect(body).not.toContain(PLANTED);
  });

  it("answers a failing Connection's key as the database's too", async () => {
    await seedProviderConnection({ state: ConnectionStates.FAILING });

    const view = await readView(
      await bootApp("generator:\n  provider: anthropic\n"),
    );

    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.WITHHELD },
    });
  });

  it("names the variable a Connection replaced while it is still set", async () => {
    await seedProviderConnection();
    await markKeyVariableRead(ConnectionTypes.ANTHROPIC);
    const app = await bootApp(
      ACME_KEY_FILE,
      new Set(["ACME_ANTHROPIC_KEY", "OPENAI_API_KEY"]),
    );

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.WITHHELD },
      leftover: "generator.apiKeyEnv",
      leftoverVariable: "ACME_ANTHROPIC_KEY",
    });
    expect(findKey(view, InstanceConfigKeys.OPENAI_KEY)).toEqual({
      key: InstanceConfigKeys.OPENAI_KEY,
      livesIn: KeyLocations.DEFAULT,
      value: { type: ConfigValueTypes.VARIABLE, variable: "OPENAI_API_KEY" },
    });
  });

  it("names no leftover variable once the environment drops it", async () => {
    await seedProviderConnection();
    await markKeyVariableRead(ConnectionTypes.ANTHROPIC);

    const view = await readView(await bootApp(ACME_KEY_FILE, new Set()));

    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).not.toHaveProperty(
      "leftoverVariable",
    );
  });

  it("answers a key the worker read and no Connection holds as not set", async () => {
    await markKeyVariableRead(ConnectionTypes.ANTHROPIC);
    await seedProviderConnection({ state: ConnectionStates.PENDING });

    const view = await readView(
      await bootApp(ACME_KEY_FILE, new Set(["ACME_ANTHROPIC_KEY"])),
    );

    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.DATABASE,
      leftover: "generator.apiKeyEnv",
      leftoverVariable: "ACME_ANTHROPIC_KEY",
    });
  });

  it("keeps naming the variable of a key the worker has not read yet", async () => {
    await seedProviderConnection({ state: ConnectionStates.PENDING });

    const view = await readView(
      await bootApp(ACME_KEY_FILE, new Set(["ACME_ANTHROPIC_KEY"])),
    );

    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.FILE,
      value: {
        type: ConfigValueTypes.VARIABLE,
        variable: "ACME_ANTHROPIC_KEY",
      },
    });
  });

  it("answers the URL fallback token its Connection holds as withheld", async () => {
    await seedProviderConnection({
      type: ConnectionTypes.GITHUB,
      secret: `ghp_${PLANTED}FALLBACK`,
    });
    await markKeyVariableRead(ConnectionTypes.GITHUB);
    const app = await bootApp(
      "operators: [101]\n",
      new Set(["MERGEBRIEF_URL_FALLBACK_TOKEN"]),
    );

    const res = await readAsCookie(app);

    const body = await res.text();
    const view = JSON.parse(body) as InstanceConfigView;
    expect(findKey(view, InstanceConfigKeys.URL_FALLBACK_TOKEN)).toEqual({
      key: InstanceConfigKeys.URL_FALLBACK_TOKEN,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.WITHHELD },
      leftoverVariable: "MERGEBRIEF_URL_FALLBACK_TOKEN",
    });
    expect(body).not.toContain(PLANTED);
  });

  it("answers a read URL fallback token with no Connection as not set", async () => {
    await markKeyVariableRead(ConnectionTypes.GITHUB);

    const view = await readView(await bootApp("operators: [101]\n", new Set()));

    expect(findKey(view, InstanceConfigKeys.URL_FALLBACK_TOKEN)).toEqual({
      key: InstanceConfigKeys.URL_FALLBACK_TOKEN,
      livesIn: KeyLocations.DATABASE,
    });
  });

  it("lists only the keys the configured provider reads", async () => {
    const view = await readView(
      await bootApp("generator:\n  provider: claude-code\n"),
    );

    expect(findKey(view, InstanceConfigKeys.COMMAND)).toEqual({
      key: InstanceConfigKeys.COMMAND,
      livesIn: KeyLocations.DEFAULT,
      value: { type: ConfigValueTypes.SCALAR, scalar: "claude" },
    });
    expect(findKey(view, InstanceConfigKeys.HARD_TIMEOUT)).toBeDefined();
    expect(findKey(view, InstanceConfigKeys.BASE_URL)).toBeUndefined();
    expect(findKey(view, InstanceConfigKeys.REFERER)).toBeUndefined();
  });

  it("answers every provider from a checkout, the CLI providers last", async () => {
    const view = await readView(buildApp());

    expect(view.generatorProviders).toEqual([
      "anthropic",
      "openai",
      "openrouter",
      "claude-code",
      "codex",
      "cursor",
    ]);
  });

  it("answers only the API providers in the shipped image", async () => {
    const view = await readView(buildImageApp());

    expect(view.generatorProviders).toEqual([
      "anthropic",
      "openai",
      "openrouter",
    ]);
  });

  it("lists the CLI timers for an API provider outside the image", async () => {
    const view = await readView(buildApp());

    expect(findKey(view, InstanceConfigKeys.HARD_TIMEOUT)).toEqual({
      key: InstanceConfigKeys.HARD_TIMEOUT,
      livesIn: KeyLocations.DATABASE,
    });
    expect(findKey(view, InstanceConfigKeys.KILL_GRACE)).toBeDefined();
    expect(findKey(view, InstanceConfigKeys.COMMAND)).toBeUndefined();
  });

  it("lists no CLI timer in the shipped image", async () => {
    const view = await readView(buildImageApp());

    expect(findKey(view, InstanceConfigKeys.HARD_TIMEOUT)).toBeUndefined();
    expect(
      findKey(view, InstanceConfigKeys.INACTIVITY_TIMEOUT),
    ).toBeUndefined();
    expect(findKey(view, InstanceConfigKeys.KILL_GRACE)).toBeUndefined();
  });

  it.each([
    ["an anthropic", ANTHROPIC_SECRETS_FILE],
    ["an openrouter", OPENROUTER_SECRETS_FILE],
  ])(
    "sends no secret value, fragment of one or extension key of %s file",
    async (_label, file) => {
      vi.stubEnv("ANTHROPIC_API_KEY", `sk-ant-${PLANTED}ENVKEY`);
      vi.stubEnv("OPENROUTER_API_KEY", `sk-or-${PLANTED}ENVKEY`);
      vi.stubEnv("ACME_JIRA_TOKEN", `${PLANTED}JIRAENV`);
      vi.stubEnv("NOTION_TOKEN", `secret_${PLANTED}NOTIONENV`);
      vi.stubEnv("MERGEBRIEF_URL_FALLBACK_TOKEN", `ghp_${PLANTED}ENVFALLBACK`);

      const res = await readAsCookie(await bootApp(file));

      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(PLANTED);
      expect(text).not.toContain("x-secrets");
      expect(text).not.toContain("gateway-user");
      expect(text).not.toContain("mirror-user");
      expect(text).not.toContain("ref-user");
    },
  );

  it("withholds a pasted key and strips URLs to origin and path", async () => {
    const view = await readView(await bootApp(ANTHROPIC_SECRETS_FILE));

    expect(findKey(view, InstanceConfigKeys.ANTHROPIC_KEY)).toEqual({
      key: InstanceConfigKeys.ANTHROPIC_KEY,
      livesIn: KeyLocations.FILE,
      value: { type: ConfigValueTypes.WITHHELD },
    });
    expect(findKey(view, InstanceConfigKeys.BASE_URL)).toEqual({
      key: InstanceConfigKeys.BASE_URL,
      livesIn: KeyLocations.FILE,
      value: {
        type: ConfigValueTypes.SCALAR,
        scalar: "https://gateway.example.com/root",
      },
    });
    expect(findKey(view, InstanceConfigKeys.UPDATE_CHECK_URL)).toMatchObject({
      livesIn: KeyLocations.FILE,
      value: { scalar: "https://mirror.example.com/manifest.json" },
    });
  });

  const TRACKERS_FILE = [
    "contextSources:",
    "  - type: notion",
    "  - type: jira",
    "    site: acme.atlassian.net",
    "    linkHosts: [jira.acme.com]",
  ].join("\n");
  const JIRA_EMAIL = `ops-${PLANTED}@acme.example`;

  function seedTrackerConnection(
    type: typeof ConnectionTypes.NOTION | typeof ConnectionTypes.JIRA,
    state: SeedConnectionInput["state"] = ConnectionStates.ACTIVE,
  ): Promise<ConnectionSummary> {
    const isJira = type === ConnectionTypes.JIRA;
    const token = `${PLANTED}TRACKERTOKEN0123`;
    return seedConnection(harness.handle, {
      type,
      state,
      host: isJira ? "https://acme.atlassian.net" : "https://api.notion.com",
      secret: isJira
        ? formatJiraCredential({ email: JIRA_EMAIL, token })
        : token,
      keyProvider: kp,
      keyRef: KEY_REF,
    });
  }

  it("answers a Jira Connection's account and site as the database's", async () => {
    await seedTrackerConnection(ConnectionTypes.JIRA);
    const app = await bootApp(TRACKERS_FILE);

    const res = await readAsCookie(app);
    const body = await res.text();
    const view = JSON.parse(body) as InstanceConfigView;

    for (const key of [
      InstanceConfigKeys.JIRA_TOKEN,
      InstanceConfigKeys.JIRA_EMAIL,
    ]) {
      expect(findKey(view, key)).toEqual({
        key,
        livesIn: KeyLocations.DATABASE,
        value: { type: ConfigValueTypes.WITHHELD },
        leftover: "contextSources.jira",
      });
    }
    expect(findKey(view, InstanceConfigKeys.JIRA_SITE)).toEqual({
      key: InstanceConfigKeys.JIRA_SITE,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.SCALAR, scalar: "acme.atlassian.net" },
      leftover: "contextSources.jira",
    });
    expect(body).not.toContain(PLANTED);
  });

  it("answers a Notion token read once with no Connection as not set", async () => {
    await markKeyVariableRead(ConnectionTypes.NOTION);
    await seedTrackerConnection(
      ConnectionTypes.NOTION,
      ConnectionStates.PENDING,
    );

    const view = await readView(await bootApp(""));

    expect(findKey(view, InstanceConfigKeys.NOTION_TOKEN)).toEqual({
      key: InstanceConfigKeys.NOTION_TOKEN,
      livesIn: KeyLocations.DATABASE,
    });
    expect(findKey(view, InstanceConfigKeys.JIRA_SITE)).toEqual({
      key: InstanceConfigKeys.JIRA_SITE,
      livesIn: KeyLocations.DEFAULT,
    });
  });

  it("answers the Jira link hosts from the database, copied from the file", async () => {
    const app = await bootApp(TRACKERS_FILE);
    const copied = findKey(
      await readView(app),
      InstanceConfigKeys.JIRA_LINK_HOSTS,
    );

    await setTestSettingValue(
      harness.handle,
      InstanceConfigKeys.JIRA_LINK_HOSTS,
      ["tix.acme.io"],
    );
    const saved = findKey(
      await readView(app),
      InstanceConfigKeys.JIRA_LINK_HOSTS,
    );

    expect(copied).toEqual({
      key: InstanceConfigKeys.JIRA_LINK_HOSTS,
      livesIn: KeyLocations.DATABASE,
      value: { type: ConfigValueTypes.LIST, items: ["jira.acme.com"] },
      leftover: "contextSources.jira",
    });
    expect(saved).toMatchObject({
      value: { type: ConfigValueTypes.LIST, items: ["tix.acme.io"] },
    });
  });

  it("answers trackers from the database, siblingRepos from the file", async () => {
    const app = await bootApp(
      [
        "trackers:",
        "  - kind: jira",
        "    projectKeys: [OPS]",
        "  - kind: github",
        "    siblingRepos: true",
      ].join("\n"),
    );

    const view = await readView(app);

    expect(findKey(view, InstanceConfigKeys.TRACKERS)).toEqual({
      key: InstanceConfigKeys.TRACKERS,
      livesIn: KeyLocations.DATABASE,
      value: {
        type: ConfigValueTypes.LIST,
        items: ["jira: { projectKeys: [OPS] }", "github"],
      },
      leftover: "trackers.jira",
    });
    expect(findKey(view, InstanceConfigKeys.SIBLING_REPOS)).toEqual({
      key: InstanceConfigKeys.SIBLING_REPOS,
      livesIn: KeyLocations.FILE,
      value: { type: ConfigValueTypes.SCALAR, scalar: true },
    });
  });

  it("names context source variables and routing options by key alone", async () => {
    const view = await readView(await bootApp(OPENROUTER_SECRETS_FILE));

    expect(findKey(view, InstanceConfigKeys.JIRA_TOKEN)).toEqual({
      key: InstanceConfigKeys.JIRA_TOKEN,
      livesIn: KeyLocations.FILE,
      value: { type: ConfigValueTypes.VARIABLE, variable: "ACME_JIRA_TOKEN" },
    });
    expect(findKey(view, InstanceConfigKeys.NOTION_TOKEN)).toEqual({
      key: InstanceConfigKeys.NOTION_TOKEN,
      livesIn: KeyLocations.DEFAULT,
      value: { type: ConfigValueTypes.VARIABLE, variable: "NOTION_TOKEN" },
    });
    expect(findKey(view, InstanceConfigKeys.PROVIDER_ROUTING)).toEqual({
      key: InstanceConfigKeys.PROVIDER_ROUTING,
      livesIn: KeyLocations.FILE,
      value: { type: ConfigValueTypes.LIST, items: ["order"] },
    });
  });

  it("refuses an Operator's API token with 403 human-only", async () => {
    const token = await seedApiToken(harness.handle, kp, AccessLevels.READ);

    const res = await buildApp().request(PATH, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      code: ApiErrorCodes.HUMAN_ONLY,
    });
  });

  it("refuses a viewer the config does not list with 403 operator-only", async () => {
    const res = await readAsCookie(buildApp(undefined, new Set([9919n])));

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      code: ApiErrorCodes.OPERATOR_ONLY,
    });
  });

  it("answers 401 without a session", async () => {
    const res = await buildApp().request(PATH);

    expect(res.status).toBe(401);
  });
});
