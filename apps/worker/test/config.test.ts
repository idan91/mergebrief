import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateRetentionBlock } from "generators";
import { RetentionFloorDays } from "types/instance-settings";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const VALID_ENV = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/db",
  PUBLIC_BASE_URL: "https://brief.example",
};

/** What the Dockerfile bakes into the worker's image. */
const IMAGE_ENV = { MERGEBRIEF_RUNTIME: "compose-worker" };

const tempDirs: string[] = [];
function configFile(contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), "worker-config-"));
  tempDirs.push(dir);
  const path = join(dir, "mergebrief.config.yaml");
  writeFileSync(path, contents);
  return path;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("loadConfig", () => {
  it("parses a valid env into the zero-config generator default", () => {
    // Key presence is createGenerator's boot check now, not loadConfig's;
    // the generator block just selects the adapter.
    const result = loadConfig(VALID_ENV);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.databaseUrl).toBe(VALID_ENV.DATABASE_URL);
    expect(result.value.generator).toEqual({ provider: "anthropic" });
    expect(result.value.publicBaseUrl).toBe(VALID_ENV.PUBLIC_BASE_URL);
    expect(result.value.autoMigrate).toBe(true);
  });

  it("carries the audit retention window, refusing one under the floor", () => {
    const keptPath = configFile("retention:\n  auditDays: 90\n");
    const kept = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: keptPath });
    expect(kept.ok && kept.value.retention.auditDays).toBe(90);
    // Unset is the default posture: keep forever.
    const unset = loadConfig(VALID_ENV);
    expect(unset.ok && unset.value.retention.auditDays).toBe(null);

    const shortPath = configFile("retention:\n  auditDays: 7\n");
    const refused = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: shortPath });
    expect(refused.ok).toBe(false);
    if (refused.ok) {
      return;
    }
    expect(refused.error.issues.join("; ")).toMatch(/retention: auditDays/);
  });

  it("carries the pull request retention window, unset means keep forever", () => {
    const keptPath = configFile("retention:\n  pullRequestDays: 30\n");
    const kept = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: keptPath });
    expect(kept.ok && kept.value.retention.pullRequestDays).toBe(30);
    const unset = loadConfig(VALID_ENV);
    expect(unset.ok && unset.value.retention.pullRequestDays).toBe(null);
  });

  it("refuses a retention window the sweeps' own floors would refuse", () => {
    const underAuditFloor = validateRetentionBlock({
      auditDays: RetentionFloorDays.AUDIT - 1,
    });
    const atAuditFloor = validateRetentionBlock({
      auditDays: RetentionFloorDays.AUDIT,
    });
    const underPullRequestFloor = validateRetentionBlock({
      pullRequestDays: RetentionFloorDays.PULL_REQUEST - 1,
    });
    const atPullRequestFloor = validateRetentionBlock({
      pullRequestDays: RetentionFloorDays.PULL_REQUEST,
    });

    expect(underAuditFloor.ok).toBe(false);
    expect(atAuditFloor.ok).toBe(true);
    expect(underPullRequestFloor.ok).toBe(false);
    expect(atPullRequestFloor.ok).toBe(true);
  });

  it("carries the pool size, ten when DATABASE_POOL_MAX is unset", () => {
    const sized = loadConfig({ ...VALID_ENV, DATABASE_POOL_MAX: "4" });
    expect(sized.ok && sized.value.poolMax).toBe(4);
    const unset = loadConfig(VALID_ENV);
    expect(unset.ok && unset.value.poolMax).toBe(10);
  });

  it("exposes MERGEBRIEF_AUTO_MIGRATE=false through persistence's loader", () => {
    const result = loadConfig({
      ...VALID_ENV,
      MERGEBRIEF_AUTO_MIGRATE: "false",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.autoMigrate).toBe(false);
  });

  it("composes the instance config's generator block", () => {
    const path = configFile(
      "generator:\n  provider: anthropic\n  model: claude-sonnet-5\n",
    );
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.generator).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5",
    });
  });

  it("carries the file's cap and draft wait for the first-boot copy", () => {
    const path = configFile(
      "spend:\n  maxGenerationsPerDay: 40\ndrafts:\n  debounceSeconds: 90\n",
    );
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.fileSettingValues).toEqual({
      maxGenerationsPerDay: 40,
      debounceSeconds: 90,
    });
    expect([...result.value.fileKeys]).toEqual(
      expect.arrayContaining([
        "spend.maxGenerationsPerDay",
        "drafts.debounceSeconds",
      ]),
    );
  });

  it("carries the defaults and no file key with no config file", () => {
    const result = loadConfig(VALID_ENV);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.fileSettingValues).toEqual({
      maxGenerationsPerDay: 300,
      debounceSeconds: null,
    });
    expect(result.value.fileKeys).toEqual(new Set());
  });

  it("carries the instance's siblingRepos, off when the config is silent", () => {
    const path = configFile(
      "trackers:\n  - kind: github\n    siblingRepos: true\n",
    );
    const on = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    const off = loadConfig(VALID_ENV);
    expect(on.ok && on.value.siblingRepos).toBe(true);
    expect(off.ok && off.value.siblingRepos).toBe(false);
  });

  it("refuses boot on a siblingRepos that is not a boolean", () => {
    const path = configFile(
      "trackers:\n  - kind: github\n    siblingRepos: yes please\n",
    );
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join(";")).toContain("siblingRepos");
  });

  it("refuses boot on a broken instance config with per-field issues", () => {
    const path = configFile("generator:\n  provider: gemini\n");
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join(";")).toContain("unknown provider");
  });

  it("composes the instance config's linkFetch block", () => {
    const path = configFile(
      "linkFetch:\n  mode: allowlist\n  hosts:\n    - docs.example.com\n",
    );
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok && result.value.linkFetch).toEqual({
      mode: "allowlist",
      hosts: ["docs.example.com"],
      maxTotalChars: 40_000,
    });
  });

  it("refuses boot on a bad linkFetch block", () => {
    const path = configFile("linkFetch:\n  mode: allowlist\n");
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues).toContain(
      'linkFetch: "hosts": the allowlist mode needs at least one host',
    );
  });

  it("refuses boot when the removed GENERATOR_API_KEY_ENV is still set", () => {
    // Loud migration: a stale deployment believes it controls the key
    // source, and silently ignoring it falls back to the default var.
    const result = loadConfig({
      ...VALID_ENV,
      GENERATOR_API_KEY_ENV: "MY_PROVIDER_KEY",
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join(";");
    expect(text).toContain("GENERATOR_API_KEY_ENV: removed");
    expect(text).toContain("Connection");
    expect(text).not.toContain("MY_PROVIDER_KEY");
  });

  it("seals Connections under SETTINGS_KEY_V1 by default", () => {
    const unset = loadConfig(VALID_ENV);
    const empty = loadConfig({ ...VALID_ENV, SETTINGS_KEY_REF: "" });

    expect(unset.ok && unset.value.settingsKeyRef).toBe("SETTINGS_KEY_V1");
    expect(empty.ok && empty.value.settingsKeyRef).toBe("SETTINGS_KEY_V1");
  });

  it("reads the key ref SETTINGS_KEY_REF names", () => {
    const result = loadConfig({
      ...VALID_ENV,
      SETTINGS_KEY_REF: "SETTINGS_KEY_V2",
    });

    expect(result.ok && result.value.settingsKeyRef).toBe("SETTINGS_KEY_V2");
  });

  it("refuses a SETTINGS_KEY_REF shaped like a key, never echoing it", () => {
    const pasted = "c2VjcmV0LWtleS1tYXRlcmlhbC0zMi1ieXRlcw==";
    const result = loadConfig({ ...VALID_ENV, SETTINGS_KEY_REF: pasted });

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join(";");
    expect(text).toContain("SETTINGS_KEY_REF: must name an env var");
    expect(text).not.toContain(pasted);
  });

  it("rejects a missing PUBLIC_BASE_URL", () => {
    const { PUBLIC_BASE_URL: _omitted, ...withoutBaseUrl } = VALID_ENV;
    const result = loadConfig(withoutBaseUrl);
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join(";")).toContain("PUBLIC_BASE_URL");
  });

  it("defaults the slot count to one when unset", () => {
    const result = loadConfig(VALID_ENV);
    expect(result.ok && result.value.concurrency).toBe(1);
  });

  it.each<[string, Record<string, string>]>([
    ["unset", {}],
    ["empty, as compose passes an unset one", { WORKER_CONCURRENCY: "" }],
  ])("defaults the image's slot count to eight when %s", (_state, slots) => {
    const result = loadConfig({ ...VALID_ENV, ...IMAGE_ENV, ...slots });
    expect(result.ok && result.value.concurrency).toBe(8);
    expect(result.ok && result.value.largeConcurrency).toBe(1);
  });

  it("keeps the slot count an operator set on the image, one included", () => {
    const result = loadConfig({
      ...VALID_ENV,
      ...IMAGE_ENV,
      WORKER_CONCURRENCY: "1",
    });
    expect(result.ok && result.value.concurrency).toBe(1);
  });

  it("parses a slot count above one", () => {
    const result = loadConfig({ ...VALID_ENV, WORKER_CONCURRENCY: "3" });
    expect(result.ok && result.value.concurrency).toBe(3);
  });

  it("rejects a slot count below one", () => {
    const result = loadConfig({ ...VALID_ENV, WORKER_CONCURRENCY: "0" });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join(";")).toContain("WORKER_CONCURRENCY");
  });

  it("rejects a non-integer slot count", () => {
    const result = loadConfig({ ...VALID_ENV, WORKER_CONCURRENCY: "abc" });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join(";")).toContain("WORKER_CONCURRENCY");
  });

  it("defaults the large pool to one slot when unset or empty", () => {
    const unset = loadConfig(VALID_ENV);
    expect(unset.ok && unset.value.largeConcurrency).toBe(1);
    const empty = loadConfig({ ...VALID_ENV, WORKER_LARGE_CONCURRENCY: "" });
    expect(empty.ok && empty.value.largeConcurrency).toBe(1);
  });

  it("parses a large pool slot count above one", () => {
    const result = loadConfig({ ...VALID_ENV, WORKER_LARGE_CONCURRENCY: "2" });
    expect(result.ok && result.value.largeConcurrency).toBe(2);
  });

  it("rejects a large pool slot count below one by name", () => {
    const result = loadConfig({ ...VALID_ENV, WORKER_LARGE_CONCURRENCY: "0" });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join(";")).toContain("WORKER_LARGE_CONCURRENCY");
  });

  it("hands the file's generator block on whole, for the first-boot copy", () => {
    const path = configFile(
      [
        "generator:",
        "  provider: anthropic",
        "  detailConcurrency: 3",
        "  forceMultiCall: true",
        "  revisionNarrative: false",
        "  hugeSpanRatio: 0.5",
      ].join("\n"),
    );
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok && result.value.generator).toEqual({
      provider: "anthropic",
      detailConcurrency: 3,
      forceMultiCall: true,
      revisionNarrative: false,
      hugeSpanRatio: 0.5,
    });
  });

  it("hands on a block with no knob set, leaving each default to the reading", () => {
    const result = loadConfig(VALID_ENV);
    expect(result.ok && result.value.generator).toEqual({
      provider: "anthropic",
    });
  });

  it.each([
    ["zero", "0"],
    ["a fraction", "1.5"],
  ])("refuses boot on a detailConcurrency of %s", (_label, value) => {
    const path = configFile(
      `generator:\n  provider: anthropic\n  detailConcurrency: ${value}\n`,
    );
    const result = loadConfig({ ...VALID_ENV, MERGEBRIEF_CONFIG: path });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.join(";")).toContain("detailConcurrency");
  });

  it("reads SERVER_VERSION unset and empty as dev", () => {
    const unset = loadConfig(VALID_ENV);
    expect(unset.ok && unset.value.serverVersion).toBe("dev");
    const empty = loadConfig({ ...VALID_ENV, SERVER_VERSION: "" });
    expect(empty.ok && empty.value.serverVersion).toBe("dev");
    const set = loadConfig({ ...VALID_ENV, SERVER_VERSION: "1.4.0" });
    expect(set.ok && set.value.serverVersion).toBe("1.4.0");
  });

  it.each([
    ["REVISION_NARRATIVE_ENABLED", "generator.revisionNarrative"],
    ["HUGE_SPAN_RATIO", "generator.hugeSpanRatio"],
  ])("refuses %s still set in the environment", (variable, configKey) => {
    const result = loadConfig({ ...VALID_ENV, [variable]: "leak-marker" });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join(";");
    expect(text).toContain(`${variable}: moved to ${configKey}`);
    expect(text).not.toContain("leak-marker");
  });

  it("ignores a moved variable left empty", () => {
    const result = loadConfig({ ...VALID_ENV, HUGE_SPAN_RATIO: "" });
    expect(result.ok).toBe(true);
  });

  it.each([
    ["PUBLIC_BASE_URL", { PUBLIC_BASE_URL: "ftp://leak-marker.test" }],
    ["SERVER_VERSION", { SERVER_VERSION: "leak-marker 1.4.0" }],
  ])("names %s without echoing its value", (key, overrides) => {
    const result = loadConfig({ ...VALID_ENV, ...overrides });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    const text = result.error.issues.join(";");
    expect(text).toContain(key);
    expect(text).not.toContain("leak-marker");
  });

  it("collects issues from multiple surfaces at once", () => {
    const result = loadConfig({ GENERATOR_API_KEY_ENV: "X" });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error.issues.length).toBeGreaterThanOrEqual(3);
  });
});
