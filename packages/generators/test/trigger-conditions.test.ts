import type { Result } from "types/utils";
import { describe, expect, it } from "vitest";

import {
  parseInstanceTriggerConditions,
  parseRepoTriggerConditions,
  resolveEffectiveTriggerConditions,
  type TriggerConditionsBlock,
  type TriggerConditionsIssue,
} from "../src/config/trigger-conditions";

function parseRepo(block: unknown) {
  const parsed = parseRepoTriggerConditions(block);
  if (!parsed.ok) {
    const issues = listIssues(parsed);
    throw new Error(issues.join("; "));
  }
  return parsed.value;
}

function parseInstance(block: unknown) {
  const parsed = parseInstanceTriggerConditions(block);
  if (!parsed.ok) {
    const issues = listIssues(parsed);
    throw new Error(issues.join("; "));
  }
  return parsed.value;
}

function listIssues(
  result: Result<TriggerConditionsBlock, readonly TriggerConditionsIssue[]>,
): readonly string[] {
  return result.ok ? [] : result.error.map((issue) => issue.message);
}

describe("parsing a triggerConditions block", () => {
  it("reads every kind in its YAML shape", () => {
    const block = parseRepo({
      readyForReview: "on",
      size: { changedLines: { max: 800 } },
      bots: { unblocked: "finished", claude: "clean" },
      reviewRequested: true,
      ci: "required",
      paths: ["src/payments/**"],
      labels: ["needs-brief"],
      titleKeywords: ["[brief]"],
      baseBranches: ["main"],
    });

    expect(block.off).toBe(false);
    const kinds = block.off ? [] : block.all.map((setting) => setting.kind);
    expect(kinds).toEqual([
      "ready-for-review",
      "size",
      "bots",
      "review-requested",
      "ci",
      "paths",
      "labels",
      "title-keywords",
      "base-branches",
    ]);
  });

  it("keys a size setting by its kebab-case measures", () => {
    const block = parseRepo({
      size: { changedLines: { max: 800 }, additions: { min: 1 } },
    });
    expect(block.off ? undefined : block.all[0]).toEqual({
      kind: "size",
      value: { "changed-lines": { max: 800 }, additions: { min: 1 } },
    });
  });

  it("refuses a size measure written in its stored kebab-case form", () => {
    const parsed = parseRepoTriggerConditions({
      size: { "changed-lines": { max: 800 } },
    });
    expect(listIssues(parsed)).not.toEqual([]);
  });

  it("reads named CI checks", () => {
    const block = parseRepo({ ci: { checks: ["build", "test"] } });
    expect(block.off ? undefined : block.all[0]).toEqual({
      kind: "ci",
      value: { mode: "named", checks: ["build", "test"] },
    });
  });

  it("reads the whole block switched off", () => {
    expect(parseRepo("off")).toEqual({ off: true });
    expect(parseRepo(false)).toEqual({ off: true });
  });

  it("records a kind switched off as dropped", () => {
    const block = parseRepo({ size: "off", labels: ["a"] });
    expect(block.off ? undefined : block.dropped).toEqual(["size"]);
  });

  it("refuses an empty block", () => {
    const issues = listIssues(parseRepoTriggerConditions({}));
    expect(issues).not.toEqual([]);
  });

  it("reports only the parse error when the lone condition fails", () => {
    const issues = listIssues(
      parseRepoTriggerConditions({ bots: { claude: "approved" } }),
    );
    expect(issues).toHaveLength(1);
    expect(issues.join(" ")).not.toContain("name at least one");
  });

  it("refuses approved and clean where the bot never gives them", () => {
    const blocks = [
      { bots: { claude: "approved" } },
      { bots: { greptile: "clean" } },
      { bots: { copilot: "approved" } },
    ];
    for (const block of blocks) {
      const issues = listIssues(parseRepoTriggerConditions(block));
      expect(issues).not.toEqual([]);
    }
  });

  it("refuses a bot outside the supported list without echoing its name", () => {
    const parsed = parseRepoTriggerConditions({
      bots: { "ghp_secret-bot": "finished" },
    });
    const issues = listIssues(parsed);
    expect(issues).not.toEqual([]);
    expect(issues.join(" ")).not.toContain("ghp_secret");
  });

  it("refuses size bounds where min exceeds max or none is set", () => {
    const blocks = [
      { size: { additions: { min: 9, max: 3 } } },
      { size: { additions: {} } },
    ];
    for (const block of blocks) {
      const issues = listIssues(parseRepoTriggerConditions(block));
      expect(issues).not.toEqual([]);
    }
  });

  it("refuses paths in the instance file", () => {
    const parsed = parseInstanceTriggerConditions({ paths: ["src/**"] });
    expect(listIssues(parsed)).not.toEqual([]);
  });

  it("reads an any group of at least two kinds", () => {
    const block = parseRepo({
      any: {
        bots: { coderabbit: "approved" },
        size: { changedLines: { max: 500 } },
      },
    });
    expect(block.off ? [] : block.any.map((setting) => setting.kind)).toEqual([
      "bots",
      "size",
    ]);
  });

  it("refuses a lone-kind any group, never inside it, or a kind set twice", () => {
    const blocks = [
      { any: { labels: ["a"] } },
      { any: { never: true, labels: ["a"] } },
      { labels: ["b"], any: { labels: ["a"], baseBranches: ["main"] } },
    ];
    for (const block of blocks) {
      const issues = listIssues(parseRepoTriggerConditions(block));
      expect(issues).not.toEqual([]);
    }
  });

  it("refuses an any group nested inside another", () => {
    const parsed = parseRepoTriggerConditions({
      any: {
        labels: ["a"],
        any: { baseBranches: ["main"], titleKeywords: ["wip"] },
      },
    });
    const issues = listIssues(parsed);
    expect(issues).toContain('triggerConditions.any: unrecognized key "any"');
  });

  it("refuses paths inside the instance file's any group", () => {
    const parsed = parseInstanceTriggerConditions({
      any: { paths: ["src/**"], labels: ["a"] },
    });
    expect(listIssues(parsed)).not.toEqual([]);
  });

  it("refuses never beside other kinds", () => {
    const parsed = parseRepoTriggerConditions({ never: true, labels: ["a"] });
    expect(listIssues(parsed)).not.toEqual([]);
  });

  it("names a list entry's index in the issue path", () => {
    const tooLong = "a".repeat(201);
    const issues = listIssues(
      parseRepoTriggerConditions({ labels: [tooLong] }),
    );
    const described = issues.join(" ");

    expect(described).toContain("triggerConditions.labels.0");
    expect(described).not.toContain("(redacted)");
  });

  it.each(["labels", "titleKeywords", "baseBranches", "paths"])(
    "reads a plain %s list as its include list",
    (key) => {
      const plain = parseRepo({ [key]: ["a", "b"] });
      const mapped = parseRepo({ [key]: { include: ["a", "b"] } });

      expect(plain).toEqual(mapped);
      expect(plain.off ? undefined : plain.all[0]?.value).toEqual({
        include: ["a", "b"],
        exclude: [],
      });
    },
  );

  it.each(["labels", "titleKeywords", "baseBranches", "paths"])(
    "reads %s with an exclude list, alone or beside include",
    (key) => {
      const alone = parseRepo({ [key]: { exclude: ["b"] } });
      const both = parseRepo({ [key]: { include: ["a"], exclude: ["b"] } });

      expect(alone.off ? undefined : alone.all[0]?.value).toEqual({
        include: [],
        exclude: ["b"],
      });
      expect(both.off ? undefined : both.all[0]?.value).toEqual({
        include: ["a"],
        exclude: ["b"],
      });
    },
  );

  it.each([
    ["an empty map", {}],
    ["an empty exclude list", { include: ["a"], exclude: [] }],
    ["an exclude entry listed twice", { exclude: ["a", "a"] }],
    ["a misspelled list", { excludes: ["a"] }],
    ["a bare name", "wip"],
  ])("refuses labels set to %s", (_case, labels) => {
    const parsed = parseRepoTriggerConditions({ labels });

    expect(listIssues(parsed)).not.toEqual([]);
  });

  it("names both list shapes when labels takes neither", () => {
    const issues = listIssues(parseRepoTriggerConditions({ labels: "wip" }));

    expect(issues).toEqual([
      "triggerConditions.labels: expected a list of names, or a map with include, exclude or both",
    ]);
  });

  it.each([
    [{ labels: ["ready", 123] }, "labels.1"],
    [{ labels: { exclude: ["wip", 123] } }, 'labels."exclude".1'],
    [{ ci: { checks: ["build", 123] } }, 'ci."checks".1'],
    [{ any: { labels: ["ready", 123], paths: ["src/**"] } }, "any.labels.1"],
  ])("locates the entry that is not text in %j", (block, location) => {
    const issues = listIssues(parseRepoTriggerConditions(block));

    expect(issues).toEqual([
      `triggerConditions.${location}: Invalid input: expected string, received number`,
    ]);
  });

  it("refuses a kind switched off while the any group sets it", () => {
    const parsed = parseRepoTriggerConditions({
      labels: "off",
      any: { labels: ["a"], baseBranches: ["main"] },
    });
    expect(listIssues(parsed)).not.toEqual([]);
  });

  it("refuses an any group that is not a map", () => {
    const issues = listIssues(parseRepoTriggerConditions({ any: ["labels"] }));
    expect(issues.join(" ")).toContain("triggerConditions.any");
  });

  it("refuses a kind switched off inside the any group", () => {
    const parsed = parseRepoTriggerConditions({
      any: { labels: "off", baseBranches: ["main"] },
    });
    expect(listIssues(parsed).join(" ")).toContain(
      "triggerConditions.any.labels",
    );
  });

  it("locates each issue by its YAML key or any, never by author text", () => {
    const parsed = parseRepoTriggerConditions({
      bots: { claude: "approved" },
      secretKey: "on",
      any: { labels: ["a"], baseBranches: "off", otherSecret: "on" },
    });
    const paths = parsed.ok ? [] : parsed.error.map((issue) => issue.path);
    expect(paths).toEqual([["bots"], [], ["any", "baseBranches"], ["any"]]);
  });

  it("refuses unknown keys at the top level and inside any", () => {
    const blocks = [
      { bogus: "on", labels: ["a"] },
      { any: { bogus: "on", labels: ["a"], baseBranches: ["main"] } },
    ];
    for (const block of blocks) {
      const issues = listIssues(parseRepoTriggerConditions(block));
      expect(issues.join(" ")).toContain('unrecognized key "bogus"');
    }
  });
});

describe("merging the instance and repo blocks", () => {
  const instance = parseInstance({
    size: { changedLines: { min: 1000 } },
    labels: ["brief-me"],
  });

  it("inherits the instance's kinds when the repo names none", () => {
    const effective = resolveEffectiveTriggerConditions(instance, undefined);
    expect(
      effective.all.map((item) => [item.setting.kind, item.setBy]),
    ).toEqual([
      ["size", "instance"],
      ["labels", "instance"],
    ]);
  });

  it("lets the repo's kind replace the instance's whole and add its own", () => {
    const repo = parseRepo({
      labels: ["other"],
      bots: { unblocked: "finished" },
    });
    const effective = resolveEffectiveTriggerConditions(instance, repo);
    expect(
      effective.all.map((item) => [
        item.setting.kind,
        item.setBy,
        item.setting.value,
      ]),
    ).toEqual([
      ["size", "instance", { "changed-lines": { min: 1000 } }],
      ["labels", "repo", { include: ["other"], exclude: [] }],
      ["bots", "repo", { unblocked: "finished" }],
    ]);
  });

  it("drops the instance's include list when the repo sets only exclude", () => {
    const repo = parseRepo({ labels: { exclude: ["wip"] } });

    const effective = resolveEffectiveTriggerConditions(instance, repo);

    const labels = effective.all.find((item) => item.setting.kind === "labels");
    expect(labels).toEqual({
      setting: { kind: "labels", value: { include: [], exclude: ["wip"] } },
      setBy: "repo",
    });
  });

  it("drops a kind the repo switches off", () => {
    const effective = resolveEffectiveTriggerConditions(
      instance,
      parseRepo({ size: "off" }),
    );
    expect(effective.all.map((item) => item.setting.kind)).toEqual(["labels"]);
  });

  it("drops every inherited kind when the repo switches the block off", () => {
    const effective = resolveEffectiveTriggerConditions(
      instance,
      parseRepo("off"),
    );
    expect(effective).toEqual({ all: [], any: [] });
  });

  it("moves an inherited kind into the repo's any group with its new value", () => {
    const repo = parseRepo({
      any: { labels: ["x"], baseBranches: ["main"] },
    });
    const effective = resolveEffectiveTriggerConditions(instance, repo);
    expect(effective.all.map((item) => item.setting.kind)).toEqual(["size"]);
    expect(
      effective.any.map((item) => [item.setting.kind, item.setBy]),
    ).toEqual([
      ["labels", "repo"],
      ["base-branches", "repo"],
    ]);
  });

  it("joins the instance's any group and the repo's into one", () => {
    const withGroup = parseInstance({
      any: { labels: ["a"], baseBranches: ["main"] },
    });
    const repo = parseRepo({
      any: { titleKeywords: ["[brief]"], size: { additions: { min: 1 } } },
    });
    const effective = resolveEffectiveTriggerConditions(withGroup, repo);
    expect(effective.all).toEqual([]);
    expect(
      effective.any.map((item) => [item.setting.kind, item.setBy]),
    ).toEqual([
      ["labels", "instance"],
      ["base-branches", "instance"],
      ["title-keywords", "repo"],
      ["size", "repo"],
    ]);
  });

  it("folds an any group left with one member into the plain conditions", () => {
    const withGroup = parseInstance({
      any: { labels: ["a"], baseBranches: ["main"] },
    });
    const effective = resolveEffectiveTriggerConditions(
      withGroup,
      parseRepo({ labels: "off" }),
    );
    expect(effective.any).toEqual([]);
    expect(effective.all.map((item) => item.setting.kind)).toEqual([
      "base-branches",
    ]);
  });
});
