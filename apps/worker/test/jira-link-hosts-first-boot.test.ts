// The Jira link hosts as the worker's first boot copies them: once, from the
// config file's Jira entry, as the api's first boot does.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readStoredJiraLinkHosts } from "generators/tracker-connections";
import { createInstanceSettingsStore } from "persistence";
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

function makeJiraFile(linkHost: string): string {
  return [
    "contextSources:",
    "  - type: jira",
    "    site: acme.atlassian.net",
    "    linkHosts:",
    `      - ${linkHost}`,
    "",
  ].join("\n");
}

function loadBootConfig(contents: string): WorkerConfig {
  const dir = mkdtempSync(join(tmpdir(), "worker-jira-hosts-"));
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

async function readLinkHosts() {
  const reading = await createInstanceSettingsStore(shared.handle).read();
  return readStoredJiraLinkHosts(reading.settings);
}

describe("the Jira link hosts after the worker's first boot", () => {
  it("are the file's Jira entry's, copied once", async () => {
    await boot(makeJiraFile("jira.acme.example"));

    await boot(makeJiraFile("other.acme.example"));

    expect(await readLinkHosts()).toEqual({
      hosts: ["jira.acme.example"],
      unreadable: false,
    });
  });
});
