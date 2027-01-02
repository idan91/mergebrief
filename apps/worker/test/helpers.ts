import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TrackerConfig } from "generators/trackers";
import { onTestFinished } from "vitest";
import { loadConfig, type WorkerConfig } from "../src/config";

export const JIRA_SITE = "acme.atlassian.net";
export const JIRA_EMAIL = "dana@acme.example";
export const JIRA_TOKEN = "jira-api-token-0123456789";
export const JIRA_CLOUD_ID = "11111111-2222-3333-4444-555555555555";
export const JIRA_TRACKER: TrackerConfig = {
  kind: "jira",
  projectKeys: ["ACME"],
};

const BOOT_ENV = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  PUBLIC_BASE_URL: "https://brief.example",
};

/** What boot receives for a config file holding `contents`; empty is no file. */
export function loadBootConfig(contents: string): WorkerConfig {
  const dir = mkdtempSync(join(tmpdir(), "worker-boot-config-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "mergebrief.config.yaml");
  writeFileSync(path, contents);
  const loaded = loadConfig({ ...BOOT_ENV, MERGEBRIEF_CONFIG: path });
  if (!loaded.ok) {
    throw new Error(loaded.error.issues.join("; "));
  }
  return loaded.value;
}
