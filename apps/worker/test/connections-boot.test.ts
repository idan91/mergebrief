// What boot does to Connections: the provider key the environment held is
// sealed into its Connection once, rows under an older key ref are sealed
// again, and the settings key is required only when a secret needs it.
import { randomBytes } from "node:crypto";
import type { ContextSourcesConfig, GeneratorConfig } from "generators";
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import { DEFAULT_LINK_FETCH } from "generators/link-fetch";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createInstanceSettingsStore,
  ENV_KEYS_READ_SETTING_KEY,
  openConnectionSecret,
  parseJiraCredential,
  type ConnectionStore,
  type InstanceSettingsStore,
} from "persistence";
import { seedConnection, setTestSettingValue } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { QueueTasks } from "types/jobs";
import { describe, expect, it } from "vitest";
import { prepareConnections } from "../src/connections/boot";
import { UNOPENABLE_ERRORS } from "../src/connections/consts";
import { UnopenableReasons } from "../src/connections/types";
import { seedInstanceSettings } from "../src/first-boot";
import {
  captureLogger,
  makeReviewerId,
  type CapturedLogger,
} from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";
import { JIRA_EMAIL, JIRA_TOKEN } from "./helpers";

const shared = registerSharedPglite();

const KEY_REF = "SETTINGS_KEY_V1";
const NEW_KEY_REF = "SETTINGS_KEY_V2";
const SETTINGS_KEYS = {
  [KEY_REF]: randomBytes(32).toString("base64"),
  [NEW_KEY_REF]: randomBytes(32).toString("base64"),
};
const ENV_KEY = "sk-ant-api03-env-key-0123456789abcdef";
const ANTHROPIC_FILE: GeneratorConfig = { provider: "anthropic" };

interface BootInputs {
  readonly file?: GeneratorConfig;
  readonly contextSources?: ContextSourcesConfig;
  readonly env?: Record<string, string>;
  readonly keyRef?: string;
  readonly settings?: Pick<InstanceSettingsStore, "read" | "save">;
  /** The dotted paths the config file sets. */
  readonly fileKeys?: readonly string[];
  readonly connections?: ConnectionStore;
}

interface Boot {
  readonly result: Awaited<ReturnType<typeof prepareConnections>>;
  readonly log: CapturedLogger;
}

/** One boot of a worker whose config file holds `file` and whose env is `env`, the settings keys included unless the env leaves them out. */
async function boot(inputs: BootInputs = {}): Promise<Boot> {
  const file = inputs.file ?? ANTHROPIC_FILE;
  const env = inputs.env ?? { ...SETTINGS_KEYS, ANTHROPIC_API_KEY: ENV_KEY };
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
  const result = await prepareConnections({
    connections: inputs.connections ?? createConnectionStore(shared.handle),
    settings: inputs.settings ?? createInstanceSettingsStore(shared.handle),
    env,
    keyProvider: createEnvKeyProvider(env),
    keyRef: inputs.keyRef ?? KEY_REF,
    fileGenerator: file,
    contextSources: inputs.contextSources ?? [],
    fileKeys: new Set(inputs.fileKeys),
    log: log.logger,
  });
  return { result, log };
}

function listConnections() {
  return createConnectionStore(shared.handle).list();
}

async function listReadTypes(): Promise<string[]> {
  const reading = await createInstanceSettingsStore(shared.handle).read();
  const entries = reading.entries.get(ENV_KEYS_READ_SETTING_KEY) ?? [];
  return entries.map((entry) => entry.entryKey);
}

/** Every secret the stored rows open to under the test's settings keys. */
async function openStoredSecrets(): Promise<unknown[]> {
  const sealed = await createConnectionStore(shared.handle).listSealed();
  const keys = createEnvKeyProvider(SETTINGS_KEYS);
  return Promise.all(sealed.map((row) => openConnectionSecret(keys, row)));
}

function readLeftoverLines(log: CapturedLogger) {
  return log
    .readLines()
    .filter((line) => String(line["msg"]).includes("no longer read"));
}

describe("the first boot with a provider key in the environment", () => {
  it("seals the key as the provider's active Connection, saved by nobody", async () => {
    const { result } = await boot();

    expect(result.ok).toBe(true);
    expect(await listConnections()).toEqual([
      expect.objectContaining({
        type: ConnectionTypes.ANTHROPIC,
        host: "https://api.anthropic.com",
        state: ConnectionStates.ACTIVE,
        lastFour: "cdef",
        setBy: undefined,
      }),
    ]);
    expect(await openStoredSecrets()).toEqual([{ ok: true, value: ENV_KEY }]);
    expect(await listReadTypes()).toEqual([ConnectionTypes.ANTHROPIC]);
  });

  it("reads no key while the stored generator row does not parse", async () => {
    await setTestSettingValue(shared.handle, GENERATOR_SETTING_KEY, {
      provider: "anthropic",
      apiKeyEnv: "NOT_A_STORED_FIELD",
    });

    const { result } = await boot();

    expect(result.ok).toBe(true);
    expect(await listConnections()).toEqual([]);
    expect(await listReadTypes()).toEqual([]);
  });

  it("queues a check of the key it seals", async () => {
    await boot();

    const [row] = await listConnections();
    expect(await readCheckJobs()).toEqual([
      { payload: { connection_id: row?.id } },
    ]);
  });

  it("reads the variable the file's apiKeyEnv names", async () => {
    const file: GeneratorConfig = {
      provider: "anthropic",
      apiKeyEnv: "MY_PROVIDER_KEY",
    };
    const env = {
      ...SETTINGS_KEYS,
      MY_PROVIDER_KEY: ENV_KEY,
      ANTHROPIC_API_KEY: "sk-ant-api03-not-the-configured-one",
    };

    await boot({ file, env });

    expect(await openStoredSecrets()).toEqual([{ ok: true, value: ENV_KEY }]);
  });

  it("seals for the file's own gateway host", async () => {
    const file: GeneratorConfig = {
      provider: "anthropic",
      baseUrl: "https://gateway.internal.example:8443",
    };

    await boot({ file });

    const rows = await listConnections();
    expect(rows.map((row) => row.host)).toEqual([
      "https://gateway.internal.example:8443",
    ]);
  });

  it("does nothing on a second boot", async () => {
    await boot();
    const first = await listConnections();

    const { result } = await boot();

    expect(result.ok).toBe(true);
    expect(await listConnections()).toEqual(first);
    expect(await listReadTypes()).toEqual([ConnectionTypes.ANTHROPIC]);
  });

  it("never seals back a Connection that was removed", async () => {
    await boot();
    await shared.raw("delete from connection");

    const { result } = await boot();

    expect(result.ok).toBe(true);
    expect(await listConnections()).toEqual([]);
  });

  it("leaves a Connection an Operator already saved", async () => {
    const saved = await seedConnection(shared.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.ACTIVE,
      secret: "sk-ant-api03-saved-by-an-operator-000",
      host: "https://api.anthropic.com",
      keyProvider: createEnvKeyProvider(SETTINGS_KEYS),
      keyRef: KEY_REF,
    });

    await boot();

    const rows = await listConnections();
    expect(rows.map((row) => row.id)).toEqual([saved.id]);
    expect(await listReadTypes()).toEqual([ConnectionTypes.ANTHROPIC]);
  });

  it("seals once when the first boot stopped before recording the read", async () => {
    const store = createInstanceSettingsStore(shared.handle);
    const stopping: Pick<InstanceSettingsStore, "read" | "save"> = {
      read: () => store.read(),
      save: () => Promise.reject(new Error("the process stopped here")),
    };
    await expect(boot({ settings: stopping })).rejects.toThrow("stopped here");
    const first = await listConnections();

    const { result } = await boot();

    expect(result.ok).toBe(true);
    expect(first).toHaveLength(1);
    expect(await listConnections()).toEqual(first);
    expect(await listReadTypes()).toEqual([ConnectionTypes.ANTHROPIC]);
  });

  it("writes the key to no log line", async () => {
    const { log } = await boot();

    expect(JSON.stringify(log.readLines())).not.toContain(ENV_KEY);
  });
});

describe("the first boot with no provider key in the environment", () => {
  it("seals nothing and still records the provider as read", async () => {
    const { result } = await boot({ env: {} });

    expect(result.ok).toBe(true);
    expect(await listConnections()).toEqual([]);
    expect(await listReadTypes()).toEqual([ConnectionTypes.ANTHROPIC]);
  });

  it("seals nothing when the key is set only after that boot", async () => {
    await boot({ env: {} });

    await boot();

    expect(await listConnections()).toEqual([]);
  });

  it("reads nothing for a harness provider", async () => {
    const { result } = await boot({ file: { provider: "claude-code" } });

    expect(result.ok).toBe(true);
    expect(await listConnections()).toEqual([]);
    expect(await listReadTypes()).toEqual([]);
  });

  it("reads nothing through an apiKeyEnv that is no variable name", async () => {
    const pasted = "sk-ant-api03-pasted-into-the-file";
    const file: GeneratorConfig = { provider: "anthropic", apiKeyEnv: pasted };

    const { result, log } = await boot({ file });

    expect(result.ok).toBe(true);
    expect(await listConnections()).toEqual([]);
    expect(JSON.stringify(log.readLines())).not.toContain(pasted);
  });
});

describe("the settings key at boot", () => {
  it("refuses boot when an env key must be sealed and it is missing", async () => {
    const { result } = await boot({ env: { ANTHROPIC_API_KEY: ENV_KEY } });

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join("; ");
    expect(text).toContain("SETTINGS_KEY_V1");
    expect(text).toContain("openssl rand -base64 32");
    expect(text).not.toContain(ENV_KEY);
    expect(await listConnections()).toEqual([]);
    expect(await listReadTypes()).toEqual([]);
  });

  it("seals the env key on the boot after the settings key is set", async () => {
    await boot({ env: { ANTHROPIC_API_KEY: ENV_KEY } });

    const { result } = await boot();

    expect(result.ok).toBe(true);
    expect(await openStoredSecrets()).toEqual([{ ok: true, value: ENV_KEY }]);
  });

  it("refuses boot when a sealed row exists and it is missing", async () => {
    await boot();

    const { result } = await boot({ env: {} });

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("SETTINGS_KEY_V1");
  });

  it("refuses boot naming the ref SETTINGS_KEY_REF points at", async () => {
    const { result } = await boot({
      env: { ANTHROPIC_API_KEY: ENV_KEY },
      keyRef: NEW_KEY_REF,
    });

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join("; ")).toContain("SETTINGS_KEY_V2");
  });

  it("is not needed with no Connection and no env key", async () => {
    const { result } = await boot({ env: {} });

    expect(result.ok).toBe(true);
  });
});

describe("re-sealing at boot", () => {
  it("seals every row again under the current key ref, ids unchanged", async () => {
    await boot();
    const before = await createConnectionStore(shared.handle).listSealed();

    const { result, log } = await boot({ keyRef: NEW_KEY_REF });

    const after = await createConnectionStore(shared.handle).listSealed();
    expect(result.ok).toBe(true);
    expect(after.map((row) => [row.id, row.keyRef])).toEqual(
      before.map((row) => [row.id, NEW_KEY_REF]),
    );
    expect(await openStoredSecrets()).toEqual([{ ok: true, value: ENV_KEY }]);
    expect(log.readLines()).toContainEqual(
      expect.objectContaining({ count: 1, keyRef: NEW_KEY_REF }),
    );
  });

  it("marks a row whose old key is gone failing, naming it by type and id", async () => {
    await boot();
    const [before] = await createConnectionStore(shared.handle).listSealed();
    const onlyNewKey = { [NEW_KEY_REF]: SETTINGS_KEYS[NEW_KEY_REF] };

    const { result, log } = await boot({
      env: onlyNewKey,
      keyRef: NEW_KEY_REF,
    });

    expect(result.ok).toBe(true);
    const [after] = await createConnectionStore(shared.handle).listSealed();
    expect(after).toMatchObject({
      id: before?.id,
      keyRef: before?.keyRef,
      sealedSecret: before?.sealedSecret,
      state: ConnectionStates.FAILING,
    });
    const [row] = await listConnections();
    expect(row?.lastCheckError).toContain("settings key");
    expect(row?.lastCheckError).not.toContain("SETTINGS_KEY");
    expect(log.readLines()).toContainEqual(
      expect.objectContaining({
        connectionType: ConnectionTypes.ANTHROPIC,
        connectionId: before?.id,
      }),
    );
  });
});

describe("a failing Connection at boot", () => {
  it("queues no check of a row saved for another host than the file's", async () => {
    await seedConnection(shared.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.FAILING,
      secret: ENV_KEY,
      host: "https://gateway.example.test",
      keyProvider: createEnvKeyProvider(SETTINGS_KEYS),
      keyRef: KEY_REF,
      lastCheckError: "the secret was saved for another host",
    });

    const { result } = await boot({ env: SETTINGS_KEYS });

    expect(result.ok).toBe(true);
    expect(await readCheckJobs()).toEqual([]);
  });

  it("queues the check of a row that opens under the host in effect", async () => {
    const failing = await seedConnection(shared.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.FAILING,
      secret: ENV_KEY,
      host: "https://api.anthropic.com",
      keyProvider: createEnvKeyProvider(SETTINGS_KEYS),
      keyRef: KEY_REF,
      lastCheckError: UNOPENABLE_ERRORS[UnopenableReasons.SEAL],
    });

    await boot({ env: SETTINGS_KEYS });

    expect(await readCheckJobs()).toEqual([
      { payload: { connection_id: failing.id } },
    ]);
  });

  it("queues no check of a row its vendor refused", async () => {
    await seedConnection(shared.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.FAILING,
      secret: ENV_KEY,
      host: "https://api.anthropic.com",
      keyProvider: createEnvKeyProvider(SETTINGS_KEYS),
      keyRef: KEY_REF,
      lastCheckAt: new Date(Date.now() - 3_600_000),
      lastCheckError: "invalid x-api-key",
    });

    await boot({ env: SETTINGS_KEYS });

    expect(await readCheckJobs()).toEqual([]);
  });

  it("boots when asking for a check fails, and the next boot asks again", async () => {
    const store = createConnectionStore(shared.handle);
    const failingAsk: ConnectionStore = {
      ...store,
      requestRecheck: () => Promise.reject(new Error("queue unavailable")),
    };

    const first = await boot({ connections: failingAsk });
    const firstJobs = await readCheckJobs();
    await boot();

    expect(first.result.ok).toBe(true);
    expect(first.log.readLines()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        connectionType: ConnectionTypes.ANTHROPIC,
        err: expect.objectContaining({ message: "queue unavailable" }),
      }),
    );
    expect(firstJobs).toEqual([]);
    const [row] = await listConnections();
    expect(await readCheckJobs()).toEqual([
      { payload: { connection_id: row?.id } },
    ]);
  });
});

describe("a config line that names a Connection's variable", () => {
  const KEY_FILE: GeneratorConfig = {
    provider: "anthropic",
    apiKeyEnv: "MY_PROVIDER_KEY",
  };
  const readLineWarnings = (log: CapturedLogger) =>
    log
      .readLines()
      .filter((line) =>
        String(line["msg"]).includes("generator.apiKeyEnv is no longer read"),
      );

  it("is not named while the boot that would read the variable is refused", async () => {
    const { result, log } = await boot({
      file: KEY_FILE,
      env: { MY_PROVIDER_KEY: ENV_KEY },
      fileKeys: ["generator.apiKeyEnv"],
    });

    expect(result.ok).toBe(false);
    expect(readLineWarnings(log)).toEqual([]);
  });

  it("is named once the worker read the variable", async () => {
    const env = { ...SETTINGS_KEYS, MY_PROVIDER_KEY: ENV_KEY };
    await boot({ file: KEY_FILE, env: { MY_PROVIDER_KEY: ENV_KEY } });

    const { result, log } = await boot({
      file: KEY_FILE,
      env,
      fileKeys: ["generator.apiKeyEnv"],
    });

    expect(result.ok).toBe(true);
    expect(readLineWarnings(log)).toEqual([
      expect.objectContaining({ level: "warn" }),
    ]);
  });

  it("names another provider and the Connection its baseUrl serves", async () => {
    await boot();
    const file: GeneratorConfig = {
      provider: "openai",
      model: "gpt-5",
      baseUrl: "https://gateway.example.test/v1",
    };

    const { log } = await boot({
      file,
      fileKeys: ["generator.provider", "generator.model", "generator.baseUrl"],
    });

    const named = log
      .readLines()
      .filter((line) => String(line["msg"]).includes("generator.provider"));
    expect(named).toEqual([
      expect.objectContaining({
        msg: expect.stringContaining(
          "generator.baseUrl is still read as the openai Connection's host",
        ),
      }),
    ]);
    expect(String(named[0]?.["msg"])).not.toContain("gateway.example.test");
  });

  it("names a tracker entry only once its type was read", async () => {
    const { log } = await boot({
      file: { provider: "claude-code" },
      contextSources: [{ type: "notion" }],
      env: { ...SETTINGS_KEYS, NOTION_TOKEN: "ntn_entry_token_0123456789abcd" },
      fileKeys: ["contextSources.notion"],
    });

    const named = log
      .readLines()
      .filter((line) =>
        String(line["msg"]).includes("contextSources.notion is no longer read"),
      );
    expect(named).toHaveLength(1);
  });
});

describe("a provider key variable left in the environment", () => {
  it("is named on the boot that sealed it and on every later boot", async () => {
    const first = await boot();
    const second = await boot();

    for (const { log } of [first, second]) {
      const lines = readLeftoverLines(log);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        variable: "ANTHROPIC_API_KEY",
        connectionType: ConnectionTypes.ANTHROPIC,
      });
      expect(String(lines[0]?.["msg"])).toContain("the anthropic Connection");
      expect(JSON.stringify(lines)).not.toContain(ENV_KEY);
    }
  });

  it("is not named once it is removed", async () => {
    await boot();

    const { log } = await boot({ env: SETTINGS_KEYS });

    expect(readLeftoverLines(log)).toEqual([]);
  });

  it("says nothing was sealed for a variable set after its one read", async () => {
    await boot({ env: SETTINGS_KEYS });

    const { log } = await boot();

    const lines = readLeftoverLines(log);
    expect(lines).toEqual([
      expect.objectContaining({ variable: "ANTHROPIC_API_KEY" }),
    ]);
    const message = String(lines[0]?.["msg"]);
    expect(message).toContain("nothing was sealed");
    expect(message).not.toContain("Connection holds the provider's key");
  });

  it("says the Connection was removed, not that nothing was sealed", async () => {
    await boot();
    await createConnectionStore(shared.handle).remove(
      ConnectionTypes.ANTHROPIC,
    );

    const { log } = await boot();

    const message = String(readLeftoverLines(log)[0]?.["msg"]);
    expect(message).toContain("the anthropic Connection was removed");
    expect(message).not.toContain("nothing was sealed");
  });

  it("is not named for a provider whose key was never read", async () => {
    const env = {
      ...SETTINGS_KEYS,
      ANTHROPIC_API_KEY: ENV_KEY,
      OPENAI_API_KEY: "sk-proj-not-read-yet-0123456789",
    };

    const { log } = await boot({ env });

    const variables = readLeftoverLines(log).map((line) => line["variable"]);
    expect(variables).toEqual(["ANTHROPIC_API_KEY"]);
  });
});

const NOTION_TOKEN = "ntn_env_token_0123456789abcdef";
const TRACKER_SOURCES: ContextSourcesConfig = [
  { type: "notion" },
  { type: "jira", site: "acme.atlassian.net" },
];
const TRACKER_ENV = {
  ...SETTINGS_KEYS,
  NOTION_TOKEN,
  JIRA_EMAIL,
  JIRA_API_TOKEN: JIRA_TOKEN,
};

function bootTrackers(env: Record<string, string> = TRACKER_ENV) {
  return boot({
    file: { provider: "claude-code" },
    contextSources: TRACKER_SOURCES,
    env,
  });
}

describe("the first boot with tracker tokens in the environment", () => {
  it("seals each token as its tracker's active Connection", async () => {
    const { result } = await bootTrackers();

    expect(result.ok).toBe(true);
    const rows = await listConnections();
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: ConnectionTypes.NOTION,
          host: "https://api.notion.com",
          state: ConnectionStates.ACTIVE,
          setBy: undefined,
        }),
        expect.objectContaining({
          type: ConnectionTypes.JIRA,
          host: "https://acme.atlassian.net",
          state: ConnectionStates.ACTIVE,
          lastFour: "6789",
        }),
      ]),
    );
    expect(await listReadTypes()).toEqual(
      expect.arrayContaining([ConnectionTypes.NOTION, ConnectionTypes.JIRA]),
    );
  });

  it("queues a check of each token it seals", async () => {
    await bootTrackers();

    const ids = (await listConnections()).map((row) => row.id);
    const queued = (await readCheckJobs()).map((job) => job["payload"]);
    expect(queued).toHaveLength(2);
    expect(queued).toEqual(
      expect.arrayContaining(ids.map((id) => ({ connection_id: id }))),
    );
  });

  it("seals the Jira email with its token", async () => {
    await bootTrackers();

    const opened = await openStoredSecrets();
    const jira = opened
      .map((outcome) =>
        typeof outcome === "object" && outcome !== null && "value" in outcome
          ? parseJiraCredential(String(outcome.value))
          : undefined,
      )
      .find((credential) => credential !== undefined);
    expect(jira).toEqual({ email: JIRA_EMAIL, token: JIRA_TOKEN });
  });

  it("reads the variables the file's entries name", async () => {
    const { result } = await boot({
      file: { provider: "claude-code" },
      contextSources: [{ type: "notion", tokenEnv: "TEAM_NOTION" }],
      env: { ...SETTINGS_KEYS, TEAM_NOTION: NOTION_TOKEN },
    });

    expect(result.ok).toBe(true);
    expect((await listConnections()).map((row) => row.type)).toEqual([
      ConnectionTypes.NOTION,
    ]);
  });

  it("seals no Jira account while one of its variables is empty", async () => {
    await bootTrackers({ ...TRACKER_ENV, JIRA_EMAIL: "" });

    const types = (await listConnections()).map((row) => row.type);
    expect(types).toEqual([ConnectionTypes.NOTION]);
  });

  it("leaves a tracker Connection an Operator already saved", async () => {
    const saved = await seedConnection(shared.handle, {
      type: ConnectionTypes.NOTION,
      state: ConnectionStates.ACTIVE,
      secret: "ntn_operator_token_0123456789",
      host: "https://api.notion.com",
      keyProvider: createEnvKeyProvider(SETTINGS_KEYS),
      keyRef: KEY_REF,
      lastCheckAt: new Date(),
    });

    await bootTrackers();

    const notion = (await listConnections()).filter(
      (row) => row.type === ConnectionTypes.NOTION,
    );
    expect(notion.map((row) => row.id)).toEqual([saved.id]);
    expect(await readCheckJobs()).not.toContainEqual({
      payload: { connection_id: saved.id },
    });
  });

  it("writes no token or email to a log line", async () => {
    const { log } = await bootTrackers();

    const text = JSON.stringify(log.readLines());
    expect(text).not.toContain(NOTION_TOKEN);
    expect(text).not.toContain(JIRA_EMAIL);
    expect(text).not.toContain(JIRA_TOKEN);
  });

  it("names each tracker variable still set on a later boot", async () => {
    await bootTrackers();

    const { log } = await bootTrackers();

    const variables = readLeftoverLines(log).map((line) => line["variable"]);
    expect(variables).toEqual(["NOTION_TOKEN", "JIRA_EMAIL", "JIRA_API_TOKEN"]);
    expect(JSON.stringify(log.readLines())).not.toContain(JIRA_EMAIL);
  });

  it("says nothing was sealed for a Jira account read half set", async () => {
    const halfSet = { ...TRACKER_ENV, JIRA_EMAIL: "" };
    await bootTrackers(halfSet);

    const { log } = await bootTrackers(halfSet);

    const jira = readLeftoverLines(log).filter(
      (line) => line["connectionType"] === ConnectionTypes.JIRA,
    );
    expect(jira).toEqual([
      expect.objectContaining({ variable: "JIRA_API_TOKEN" }),
    ]);
    const message = String(jira[0]?.["msg"]);
    expect(message).toContain("Connections page");
    expect(message).not.toContain("read only from its Connection");
    expect(JSON.stringify(log.readLines())).not.toContain(JIRA_TOKEN);
  });

  it("says the Connection holds a Jira account sealed before a drop", async () => {
    await bootTrackers();

    const { log } = await bootTrackers({ ...TRACKER_ENV, JIRA_EMAIL: "" });

    const jira = readLeftoverLines(log).filter(
      (line) => line["connectionType"] === ConnectionTypes.JIRA,
    );
    expect(jira).toEqual([
      expect.objectContaining({ variable: "JIRA_API_TOKEN" }),
    ]);
    const message = String(jira[0]?.["msg"]);
    expect(message).toContain("read only from its Connection");
    expect(message).not.toContain("Connections page");
  });
});

const FALLBACK_TOKEN = "github_pat_env_fallback_0123456789FALL";
const FALLBACK_ENV = {
  ...SETTINGS_KEYS,
  MERGEBRIEF_URL_FALLBACK_TOKEN: FALLBACK_TOKEN,
};

function bootFallbackToken(env: Record<string, string> = FALLBACK_ENV) {
  return boot({ file: { provider: "claude-code" }, env });
}

function readCheckJobs(): Promise<Record<string, unknown>[]> {
  return shared.raw(
    `select payload from graphile_worker.jobs
      where task_identifier = '${QueueTasks.CHECK_CONNECTION}'`,
  );
}

describe("the first boot with the URL fallback token in the environment", () => {
  it("seals it as GitHub's active Connection and queues its check", async () => {
    const { result } = await bootFallbackToken();

    expect(result.ok).toBe(true);
    const rows = await listConnections();
    expect(rows).toEqual([
      expect.objectContaining({
        type: ConnectionTypes.GITHUB,
        host: "https://api.github.com",
        state: ConnectionStates.ACTIVE,
        lastFour: "FALL",
      }),
    ]);
    expect(await listReadTypes()).toEqual([ConnectionTypes.GITHUB]);
    expect(await readCheckJobs()).toEqual([
      { payload: { connection_id: rows[0]?.id } },
    ]);
  });

  it("marks nothing read and seals nothing while the variable is unset", async () => {
    const { result } = await bootFallbackToken(SETTINGS_KEYS);

    expect(result.ok).toBe(true);
    expect(await listReadTypes()).toEqual([]);
    expect(await listConnections()).toEqual([]);
  });

  it("asks once more for the owner of a token no check has read", async () => {
    await bootFallbackToken();
    await shared.raw("delete from graphile_worker.jobs");

    await bootFallbackToken();

    expect(await readCheckJobs()).toHaveLength(1);
  });

  it("queues no check for a token whose owner is known", async () => {
    await seedConnection(shared.handle, {
      type: ConnectionTypes.GITHUB,
      state: ConnectionStates.ACTIVE,
      secret: FALLBACK_TOKEN,
      host: "https://api.github.com",
      ownerId: makeReviewerId(101n),
      keyProvider: createEnvKeyProvider(SETTINGS_KEYS),
      keyRef: KEY_REF,
      lastCheckAt: new Date(),
    });

    await bootFallbackToken();

    expect(await readCheckJobs()).toEqual([]);
  });

  it("writes the token to no log line", async () => {
    const { log } = await bootFallbackToken();

    expect(JSON.stringify(log.readLines())).not.toContain(FALLBACK_TOKEN);
  });

  it("names the variable still set on a later boot", async () => {
    await bootFallbackToken();

    const { log } = await bootFallbackToken();

    expect(readLeftoverLines(log)).toEqual([
      expect.objectContaining({
        connectionType: ConnectionTypes.GITHUB,
        variable: "MERGEBRIEF_URL_FALLBACK_TOKEN",
      }),
    ]);
  });
});
