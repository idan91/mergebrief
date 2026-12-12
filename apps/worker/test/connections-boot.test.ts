// What boot does to Connections: the provider key the environment held is
// sealed into its Connection once, rows under an older key ref are sealed
// again, and the settings key is required only when a secret needs it.
import { randomBytes } from "node:crypto";
import type { GeneratorConfig } from "generators";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createInstanceSettingsStore,
  ENV_KEYS_READ_SETTING_KEY,
  openConnectionSecret,
  type InstanceSettingsStore,
} from "persistence";
import { seedConnection } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it } from "vitest";
import { prepareConnections } from "../src/connections/boot";
import { seedInstanceSettings } from "../src/first-boot";
import { captureLogger, type CapturedLogger } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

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
  readonly env?: Record<string, string>;
  readonly keyRef?: string;
  readonly settings?: Pick<InstanceSettingsStore, "read" | "save">;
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
    },
    log.logger,
  );
  const result = await prepareConnections({
    connections: createConnectionStore(shared.handle),
    settings: inputs.settings ?? createInstanceSettingsStore(shared.handle),
    env,
    keyProvider: createEnvKeyProvider(env),
    keyRef: inputs.keyRef ?? KEY_REF,
    fileGenerator: file,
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

  it("names a row whose old key is gone by type and id, and leaves it", async () => {
    await boot();
    const before = await createConnectionStore(shared.handle).listSealed();
    const onlyNewKey = { [NEW_KEY_REF]: SETTINGS_KEYS[NEW_KEY_REF] };

    const { result, log } = await boot({
      env: onlyNewKey,
      keyRef: NEW_KEY_REF,
    });

    expect(result.ok).toBe(true);
    expect(await createConnectionStore(shared.handle).listSealed()).toEqual(
      before,
    );
    expect(log.readLines()).toContainEqual(
      expect.objectContaining({
        connectionType: ConnectionTypes.ANTHROPIC,
        connectionId: before[0]?.id,
      }),
    );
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
