import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  describeLeftoverLine,
  findContextSources,
  listMovedConfigKeys,
  loadInstanceConfig,
  resolveCredentialVariables,
  type LoadedInstanceConfig,
} from "../src/config/instance-config";

const tempDirs: string[] = [];

function writeConfigFile(contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), "mergebrief-instance-config-"));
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

describe("loadInstanceConfig", () => {
  it("reads zero-config defaults with no key from a file", () => {
    const result = loadInstanceConfig(null);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.fileKeys.size).toBe(0);
    expect(result.value.config.generator).toEqual({ provider: "anthropic" });
    expect(result.value.policy.operatorIds.size).toBe(0);
  });

  it("reads every block of the file and names each key the file sets", () => {
    const path = writeConfigFile(
      [
        "operators: [101]",
        "spend:",
        "  maxGenerationsPerDay: 300",
        "generator:",
        "  provider: claude-code",
        "  timeouts:",
        "    hardMs: 600000",
        "contextSources:",
        "  - type: jira",
        "    site: acme.atlassian.net",
        "trackers:",
        "  - kind: github",
        "    siblingRepos: true",
        "x-notes:",
        "  owner: platform",
      ].join("\n"),
    );

    const result = loadInstanceConfig(path);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect([...result.value.fileKeys].toSorted()).toEqual([
      "contextSources",
      "contextSources.jira",
      "contextSources.jira.site",
      "contextSources.jira.type",
      "generator",
      "generator.provider",
      "generator.timeouts",
      "generator.timeouts.hardMs",
      "operators",
      "spend",
      "spend.maxGenerationsPerDay",
      "trackers",
      "trackers.github",
      "trackers.github.kind",
      "trackers.github.siblingRepos",
    ]);
    expect(result.value.config.spend.maxGenerationsPerDay).toBe(300);
    expect(result.value.policy.operatorIds.has(101n)).toBe(true);
  });

  it("refuses a file the full loader refuses, as the worker does", () => {
    const path = writeConfigFile("generator:\n  provider: nope\n");

    const result = loadInstanceConfig(path);

    expect(result.ok).toBe(false);
  });

  it("refuses a file the policy loader refuses", () => {
    const path = writeConfigFile("drafts:\n  debounceSeconds: -1\n");

    const result = loadInstanceConfig(path);

    expect(result.ok).toBe(false);
  });

  it("refuses a file it cannot read", () => {
    const result = loadInstanceConfig(join(tmpdir(), "missing-config.yaml"));

    expect(result.ok).toBe(false);
  });
});

function loadFromText(contents: string): LoadedInstanceConfig {
  const result = loadInstanceConfig(writeConfigFile(contents));
  if (!result.ok) {
    throw new Error(result.error.issues.join("; "));
  }
  return result.value;
}

describe("resolveCredentialVariables", () => {
  it("names default key variables and no tracker token without an entry", () => {
    const variables = resolveCredentialVariables(
      loadFromText("").config,
      "anthropic",
    );

    expect(variables).toEqual({
      anthropicKey: { name: "ANTHROPIC_API_KEY" },
      openaiKey: { name: "OPENAI_API_KEY" },
      openrouterKey: { name: "OPENROUTER_API_KEY" },
    });
  });

  it("names the variables the file gives the provider and context sources", () => {
    const loaded = loadFromText(
      [
        "generator:",
        "  provider: openrouter",
        "  model: anthropic/claude-opus-4.8",
        "  apiKeyEnv: ROUTER_KEY",
        "contextSources:",
        "  - type: notion",
        "  - type: jira",
        "    site: acme.atlassian.net",
        "    tokenEnv: ACME_JIRA_TOKEN",
      ].join("\n"),
    );

    const variables = resolveCredentialVariables(loaded.config, "openrouter");

    expect(variables).toEqual({
      anthropicKey: { name: "ANTHROPIC_API_KEY" },
      openaiKey: { name: "OPENAI_API_KEY" },
      openrouterKey: { name: "ROUTER_KEY" },
      notionToken: { name: "NOTION_TOKEN" },
      jiraToken: { name: "ACME_JIRA_TOKEN" },
      jiraEmail: { name: "JIRA_EMAIL" },
    });
  });

  it("withholds an apiKeyEnv not shaped like a variable name", () => {
    const loaded = loadFromText(
      "generator:\n  provider: anthropic\n  apiKeyEnv: sk-ant-api03-pasted\n",
    );

    const variables = resolveCredentialVariables(loaded.config, "anthropic");

    expect(variables.anthropicKey).toEqual({});
  });

  it("names every default while the provider in effect is not the file's", () => {
    const loaded = loadFromText(
      [
        "generator:",
        "  provider: openrouter",
        "  model: anthropic/claude-opus-4.8",
        "  apiKeyEnv: ROUTER_KEY",
      ].join("\n"),
    );

    const variables = resolveCredentialVariables(loaded.config, "openai");

    expect(variables).toEqual({
      anthropicKey: { name: "ANTHROPIC_API_KEY" },
      openaiKey: { name: "OPENAI_API_KEY" },
      openrouterKey: { name: "OPENROUTER_API_KEY" },
    });
  });
});

describe("findContextSources", () => {
  it("finds each configured context source by its type", () => {
    const loaded = loadFromText(
      "contextSources:\n  - type: jira\n    site: acme.atlassian.net\n",
    );

    const sources = findContextSources(loaded.config);

    expect(sources.notion).toBeUndefined();
    expect(sources.jira?.site).toBe("acme.atlassian.net");
  });
});

describe("listMovedConfigKeys", () => {
  function readFileKeys(contents: string): ReadonlySet<string> {
    const result = loadInstanceConfig(writeConfigFile(contents));
    if (!result.ok) {
      throw new Error("the fixture config failed to load");
    }
    return result.value.fileKeys;
  }

  it("names each moved list the file still sets", () => {
    const fileKeys = readFileKeys(
      ["operators: [583231]", "allowed:", "  accounts: [9919]"].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual(["allowed.accounts"]);
  });

  it("names the triggerConditions block the file still sets", () => {
    const fileKeys = readFileKeys(
      "triggerConditions:\n  readyForReview: on\n  labels: [ready]\n",
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual(["triggerConditions"]);
  });

  it("names each linkFetch line the file still sets", () => {
    const fileKeys = readFileKeys(
      [
        "linkFetch:",
        "  mode: allowlist",
        "  hosts: [docs.example.com]",
        "  maxTotalChars: 9000",
      ].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual([
      "linkFetch.mode",
      "linkFetch.hosts",
      "linkFetch.maxTotalChars",
    ]);
  });

  it("names each attachments, retention and update check line", () => {
    const fileKeys = readFileKeys(
      [
        "attachments:",
        "  quotaFiles: 5",
        "  quotaMb: 20",
        "  quotaWindowMinutes: 15",
        "  mediaMaxMb: 50",
        "retention:",
        "  pullRequestDays: 90",
        "  auditDays: 365",
        "updateCheck:",
        "  enabled: false",
        "  url: https://mirror.example/manifest.json",
        "audit:",
        "  privateWrites: false",
      ].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual([
      "attachments.quotaFiles",
      "attachments.quotaMb",
      "attachments.quotaWindowMinutes",
      "attachments.mediaMaxMb",
      "retention.pullRequestDays",
      "retention.auditDays",
      "updateCheck.enabled",
    ]);
  });

  it("names the apiKeyEnv line a Connection replaced", () => {
    const fileKeys = readFileKeys(
      "generator:\n  provider: anthropic\n  apiKeyEnv: MY_KEY\n",
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual(["generator.apiKeyEnv"]);
    expect(describeLeftoverLine("generator.apiKeyEnv")).toContain(
      "the provider's Connection holds its key",
    );
  });

  it("names each context source entry its Connection replaced", () => {
    const fileKeys = readFileKeys(
      [
        "contextSources:",
        "  - type: notion",
        "  - type: jira",
        "    site: acme.atlassian.net",
        "    linkHosts: [jira.acme.example]",
      ].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual([
      "contextSources.notion",
      "contextSources.jira",
    ]);
    expect(describeLeftoverLine("contextSources.notion")).toContain(
      "the Notion Connection holds its token",
    );
    expect(describeLeftoverLine("contextSources.jira")).toContain(
      "the Jira Connection holds its token, email and site",
    );
  });

  it("names each tracker entry the page now holds, and never siblingRepos", () => {
    const fileKeys = readFileKeys(
      [
        "trackers:",
        "  - kind: notion",
        "    keyPrefix: ACME",
        `    databaseId: ${"a".repeat(32)}`,
        "  - kind: jira",
        "    projectKeys: [OPS]",
        "  - kind: github",
        "    issuesRepo: acme/tracker",
        "    siblingRepos: true",
      ].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual([
      "trackers.notion",
      "trackers.jira",
      "trackers.github.issuesRepo",
    ]);
  });

  it("names a bare GitHub entry whole, one with siblingRepos by issuesRepo", () => {
    const kept = readFileKeys(
      ["trackers:", "  - kind: github", "    siblingRepos: false"].join("\n"),
    );
    const bare = readFileKeys(
      ["trackers:", "  - kind: github", "    issuesRepo: acme/tracker"].join(
        "\n",
      ),
    );

    expect(listMovedConfigKeys(kept)).toEqual([]);
    expect(listMovedConfigKeys(bare)).toEqual(["trackers.github"]);
  });

  it("names nothing for a file that sets no moved key", () => {
    const fileKeys = readFileKeys("operators: [583231]");

    expect(listMovedConfigKeys(fileKeys)).toEqual([]);
  });

  it("names the daily cap and the draft wait the file still sets", () => {
    const fileKeys = readFileKeys(
      [
        "spend:",
        "  maxGenerationsPerDay: 40",
        "drafts:",
        "  debounceSeconds: 120",
      ].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual([
      "spend.maxGenerationsPerDay",
      "drafts.debounceSeconds",
    ]);
  });

  it("names the moved generator lines, never provider, model or file-only", () => {
    const fileKeys = readFileKeys(
      [
        "generator:",
        "  provider: codex",
        "  model: gpt-5.2",
        "  command: /opt/bin/codex",
        "  effort: high",
        "  fullRegeneration: always",
        "  forceMultiCall: true",
        "  detailConcurrency: 2",
        "  revisionNarrative: false",
        "  hugeSpanRatio: 0.3",
        "  timeouts:",
        "    hardMs: 600000",
        "    inactivityMs: 120000",
        "    killGraceMs: 2000",
      ].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual([
      "generator.effort",
      "generator.fullRegeneration",
      "generator.forceMultiCall",
      "generator.detailConcurrency",
      "generator.revisionNarrative",
      "generator.hugeSpanRatio",
      "generator.timeouts.hardMs",
      "generator.timeouts.inactivityMs",
      "generator.timeouts.killGraceMs",
    ]);
  });

  it("names no generator line for a block of provider and model alone", () => {
    const fileKeys = readFileKeys(
      ["generator:", "  provider: openai", "  model: gpt-5.2"].join("\n"),
    );

    expect(listMovedConfigKeys(fileKeys)).toEqual([]);
  });
});

describe("describeLeftoverLine", () => {
  it("says the line is no longer read and to remove it", () => {
    const line = describeLeftoverLine("spend.maxGenerationsPerDay");

    expect(line).toContain(
      "spend.maxGenerationsPerDay moved to Instance settings",
    );
    expect(line).toContain("no longer read");
    expect(line).toContain("remove the line from mergebrief.config.yaml");
  });
});
