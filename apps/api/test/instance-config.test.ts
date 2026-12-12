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
import type { KeyProvider } from "persistence";
import { setTestDailyCap, setTestDraftDebounce } from "persistence/testing";
import {
  AccessLevels,
  ConfigValueTypes,
  InstanceConfigKeys,
  KeyLocations,
  DailyCaps,
  type InstanceConfigKey,
  type Mutable,
} from "types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import {
  createFixedAllowedAccess,
  type AllowedAccess,
} from "../src/instance-settings/allowed-access";
import {
  createSettingsPassphrase,
  type SettingsPassphrase,
} from "../src/instance-settings/settings-passphrase";
import { testLogger } from "./logging";
import {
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
    return createApp(deps);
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
      livesIn: KeyLocations.DEFAULT,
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
      InstanceConfigKeys.ALLOWED_USERS,
      InstanceConfigKeys.ALLOWED_ACCOUNTS,
      InstanceConfigKeys.SETTINGS_PASSPHRASE,
      InstanceConfigKeys.DRAFT_DEBOUNCE,
    ]);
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
    expect(findKey(view, InstanceConfigKeys.AUDIT_RETENTION)).toMatchObject({
      livesIn: KeyLocations.FILE,
      value: { scalar: 90 },
    });
    expect(findKey(view, InstanceConfigKeys.PULL_REQUEST_RETENTION)).toEqual({
      key: InstanceConfigKeys.PULL_REQUEST_RETENTION,
      livesIn: KeyLocations.DEFAULT,
    });
  });

  it("lists only the keys the configured provider reads", async () => {
    const view = await readView(
      buildApp(loadFile("generator:\n  provider: claude-code\n")),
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

  it("sends no secret value, no fragment of one, and no extension key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", `sk-ant-${PLANTED}ENVKEY`);
    vi.stubEnv("OPENROUTER_API_KEY", `sk-or-${PLANTED}ENVKEY`);
    vi.stubEnv("ACME_JIRA_TOKEN", `${PLANTED}JIRAENV`);
    vi.stubEnv("NOTION_TOKEN", `secret_${PLANTED}NOTIONENV`);
    vi.stubEnv("MERGEBRIEF_URL_FALLBACK_TOKEN", `ghp_${PLANTED}ENVFALLBACK`);

    for (const file of [ANTHROPIC_SECRETS_FILE, OPENROUTER_SECRETS_FILE]) {
      const res = await readAsCookie(buildApp(loadFile(file)));

      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(PLANTED);
      expect(text).not.toContain("x-secrets");
      expect(text).not.toContain("gateway-user");
      expect(text).not.toContain("mirror-user");
      expect(text).not.toContain("ref-user");
    }
  });

  it("withholds a pasted key and strips URLs to origin and path", async () => {
    const view = await readView(buildApp(loadFile(ANTHROPIC_SECRETS_FILE)));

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

  it("names context source variables and routing options by key alone", async () => {
    const view = await readView(buildApp(loadFile(OPENROUTER_SECRETS_FILE)));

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
