// The instance's trigger conditions as the worker reads them: copied once from
// the config file on the first boot, then read from the Instance settings
// before each check, so a save reaches the next push with no restart.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseInstanceTriggerConditions } from "generators/trigger-conditions";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
} from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { InstanceConfigKeys } from "types/instance-config";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type WorkerConfig } from "../src/config";
import { seedInstanceSettings } from "../src/first-boot";
import {
  createSettingsTriggerConditions,
  type TriggerConditionsSource,
} from "../src/trigger-conditions";
import { captureLogger } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const VALID_ENV = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  PUBLIC_BASE_URL: "https://brief.example",
};
const READY_FILE = "triggerConditions:\n  readyForReview: on\n";
const KEY = InstanceConfigKeys.TRIGGER_CONDITIONS;
const silent = captureLogger().logger;
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function loadBootConfig(contents: string): WorkerConfig {
  const dir = mkdtempSync(join(tmpdir(), "worker-trigger-conditions-"));
  tempDirs.push(dir);
  const path = join(dir, "mergebrief.config.yaml");
  writeFileSync(path, contents);
  const loaded = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
  if (!loaded.ok) {
    throw new Error(loaded.error.issues.join("; "));
  }
  return loaded.value;
}

async function boot(contents: string): Promise<void> {
  await seedInstanceSettings(shared.handle, loadBootConfig(contents), silent);
}

function openSource(
  log: Parameters<typeof createSettingsTriggerConditions>[1] = silent,
): TriggerConditionsSource {
  const store = createInstanceSettingsStore(shared.handle);
  return createSettingsTriggerConditions(
    createInstanceSettingsReader(store),
    log,
  );
}

function parseInstance(raw: unknown) {
  const parsed = parseInstanceTriggerConditions(raw);
  if (!parsed.ok) {
    throw new Error("the fixture block does not parse");
  }
  return parsed.value;
}

describe("the instance's trigger conditions after the first boot's copy", () => {
  it("are the file's block, read from the Instance settings", async () => {
    await boot(READY_FILE);

    expect(await openSource().read()).toEqual({
      unreadable: false,
      block: parseInstance({ readyForReview: "on" }),
    });
  });

  it("are none for a file that sets no block", async () => {
    await boot("");

    expect(await openSource().read()).toEqual({ unreadable: false });
  });

  it("keep the first boot's block when the file is edited afterwards", async () => {
    await boot(READY_FILE);
    await boot("triggerConditions:\n  never: on\n");

    expect(await openSource().read()).toEqual({
      unreadable: false,
      block: parseInstance({ readyForReview: "on" }),
    });
  });

  it("follow a save on the next read, with no restart", async () => {
    await boot(READY_FILE);
    const source = openSource();
    await source.read();

    await setTestSettingValue(shared.handle, KEY, { labels: ["ready"] });

    expect(await source.read()).toEqual({
      unreadable: false,
      block: parseInstance({ labels: ["ready"] }),
    });
  });

  it("read an unparsable block as unreadable, logged once per reading", async () => {
    await boot("");
    await setTestSettingValue(shared.handle, KEY, { paths: ["secret/**"] });
    const captured = captureLogger();
    const source = openSource(captured.logger);

    const first = await source.read();
    await source.read();

    expect(first).toEqual({ unreadable: true });
    const errors = captured
      .readLines()
      .filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(KEY);
    expect(JSON.stringify(errors)).not.toContain("secret/**");
  });
});
