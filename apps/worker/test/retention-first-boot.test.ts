// The two retention windows as the worker's first boot copies them: once,
// from the config file's `retention` block, and never again after.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInstanceSettingsStore, readStoredRetention } from "persistence";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type WorkerConfig } from "../src/config";
import { seedInstanceSettings } from "../src/first-boot";
import { captureLogger } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const VALID_ENV = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  PUBLIC_BASE_URL: "https://brief.example",
};
const silent = captureLogger().logger;
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function loadBootConfig(contents: string): WorkerConfig {
  const dir = mkdtempSync(join(tmpdir(), "worker-retention-"));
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

async function readWindows() {
  const reading = await createInstanceSettingsStore(shared.handle).read();
  return readStoredRetention(reading.settings).retention;
}

describe("the retention windows after the worker's first boot", () => {
  it("are the file's block, copied once", async () => {
    await boot("retention:\n  pullRequestDays: 14\n  auditDays: 90\n");

    await boot("retention:\n  pullRequestDays: 1\n  auditDays: 30\n");

    expect(await readWindows()).toEqual({
      pullRequestDays: 14,
      auditDays: 90,
    });
  });

  it("keep forever when the file sets no retention block", async () => {
    await boot("");

    await boot("retention:\n  pullRequestDays: 1\n");

    expect(await readWindows()).toEqual({
      pullRequestDays: null,
      auditDays: null,
    });
  });
});
