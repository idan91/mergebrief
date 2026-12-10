import { describe, expect, it } from "vitest";
import type { RankableModel } from "../types";
import { rankModels } from "./rank-models";

function model(
  id: string,
  rank: number,
  overrides: Partial<RankableModel> = {},
): RankableModel {
  return { id, rank, isLead: false, ...overrides };
}

function rankIds(models: readonly RankableModel[], text: string): string[] {
  return rankModels(models, text).models.map((ranked) => ranked.id);
}

const OPENAI = [
  model("gpt-4o", 0),
  model("gpt-4o-mini", 1),
  model("chatgpt-4o-latest", 2),
  model("o4-mini", 3),
];

const ANTHROPIC = [
  model("claude-opus-5-5", 0, { displayName: "Claude Opus 5.5" }),
  model("claude-sonnet-5-5", 1, { displayName: "Claude Sonnet 5.5" }),
  model("claude-haiku-5-5", 2, { displayName: "Claude Haiku 5.5" }),
];

describe("typed text against a provider's models", () => {
  it("finds an id whatever its separators", () => {
    expect(rankIds(OPENAI, "gpt4o")[0]).toBe("gpt-4o");
  });

  it("finds an id by its words in any order", () => {
    expect(rankIds(ANTHROPIC, "opus claude")).toEqual(["claude-opus-5-5"]);
  });

  it("ignores case", () => {
    expect(rankIds(ANTHROPIC, "OPUS")).toEqual(["claude-opus-5-5"]);
  });

  it("finds a model by its display name", () => {
    const models = [model("m-1", 0, { displayName: "Fast Thinker" })];

    expect(rankIds(models, "thinker")).toEqual(["m-1"]);
  });

  it("leaves out a model one typed word matches nothing of", () => {
    expect(rankIds(ANTHROPIC, "opus gemini")).toEqual([]);
  });
});

describe("the order of matches", () => {
  it("puts the exact id first, then an id that starts with the text, then a word, then anywhere", () => {
    const models = [
      model("chatgpt-4o-latest", 0),
      model("openai/gpt-4o", 1),
      model("gpt-4o-mini", 2),
      model("gpt-4o", 3),
    ];

    expect(rankIds(models, "gpt-4o")).toEqual([
      "gpt-4o",
      "gpt-4o-mini",
      "openai/gpt-4o",
      "chatgpt-4o-latest",
    ]);
  });

  it("keeps the provider's order between equal matches", () => {
    const models = [
      model("claude-haiku-5-5", 2),
      model("claude-opus-5-5", 0),
      model("claude-sonnet-5-5", 1),
    ];

    expect(rankIds(models, "claude")).toEqual([
      "claude-opus-5-5",
      "claude-sonnet-5-5",
      "claude-haiku-5-5",
    ]);
  });

  it("ranks a model by its worst word", () => {
    const models = [model("x-megaopus-claude", 0), model("claude-opus", 1)];

    expect(rankIds(models, "opus claude")).toEqual([
      "claude-opus",
      "x-megaopus-claude",
    ]);
  });
});

describe("a typo in the text", () => {
  it("still finds the model", () => {
    expect(rankIds(ANTHROPIC, "sonet")).toEqual(["claude-sonnet-5-5"]);
  });

  it("finds two letters that changed places", () => {
    expect(rankIds(ANTHROPIC, "hiaku")).toEqual(["claude-haiku-5-5"]);
  });

  it("finds a typo in the start of a longer word", () => {
    const models = [model("deepseek-reasoner", 0)];

    expect(rankIds(models, "reasin")).toEqual(["deepseek-reasoner"]);
  });

  it("finds a typo in an id typed without its separators", () => {
    expect(rankIds(OPENAI, "gtp4o")).toContain("gpt-4o");
  });

  it("comes after every strict match, whatever the provider's order", () => {
    const models = [
      model("sonet-typo-match", 0),
      model("x-sonnet-anywhere", 1),
      model("mysonnet", 2),
    ];

    expect(rankIds(models, "sonnet")).toEqual([
      "x-sonnet-anywhere",
      "mysonnet",
      "sonet-typo-match",
    ]);
  });

  it("puts a match one edit away before one two edits away", () => {
    const models = [model("reasenor-x", 0), model("reasonor-x", 1)];

    expect(rankIds(models, "reasoner")).toEqual(["reasonor-x", "reasenor-x"]);
  });

  it("is not allowed in a word under four characters", () => {
    expect(rankIds(OPENAI, "gpx")).toEqual([]);
  });

  it("allows one edit in a word of four to seven characters, not two", () => {
    expect(rankIds(ANTHROPIC, "snet")).toEqual([]);
  });

  it("allows two edits in a word of eight or more", () => {
    const models = [model("deepseek-reasoner", 0)];

    expect(rankIds(models, "reesonor")).toEqual(["deepseek-reasoner"]);
    expect(rankIds(models, "rxxsonxr")).toEqual([]);
  });
});

describe("no typed text", () => {
  const GROUPED = [
    model("older", 2),
    model("lead-b", 3, { isLead: true }),
    model("newest", 1),
    model("lead-a", 0, { isLead: true }),
  ];

  it("opens on the lead group, then the rest, each in the provider's order", () => {
    const ranked = rankModels(GROUPED, "");

    expect(ranked.models.map((entry) => entry.id)).toEqual([
      "lead-a",
      "lead-b",
      "newest",
      "older",
    ]);
    expect(ranked.isGrouped).toBe(true);
  });

  it("is what text of only separators means", () => {
    expect(rankModels(GROUPED, " -_/. ")).toEqual(rankModels(GROUPED, ""));
  });

  it("drops the groups once text is typed", () => {
    const ranked = rankModels(GROUPED, "lead");

    expect(ranked.isGrouped).toBe(false);
    expect(ranked.models.map((entry) => entry.id)).toEqual([
      "lead-a",
      "lead-b",
    ]);
  });
});
