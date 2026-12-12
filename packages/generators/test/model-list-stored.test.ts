import { ConnectionTypes, ModelLifecycles } from "types/connections";
import { describe, expect, it } from "vitest";
import {
  OPENROUTER_LEAD_COUNT,
  STORED_MODEL_TEXT_MAX_LENGTH,
  STORED_MODELS_MAX,
} from "../src/model-list/consts";
import { arrangeStoredModels } from "../src/model-list/logic/stored-models";
import type { ProviderModel } from "../src/model-list/types";

function claude(
  id: string,
  line: string | undefined,
  overrides: Partial<ProviderModel> = {},
): ProviderModel {
  return {
    id,
    line,
    lifecycle: ModelLifecycles.ACTIVE,
    supportsStructuredOutput: true,
    ...overrides,
  };
}

describe("arranging Anthropic's models for the store", () => {
  it("keeps only the models that say they support structured output", () => {
    const stored = arrangeStoredModels(ConnectionTypes.ANTHROPIC, [
      claude("claude-yes", "opus"),
      claude("claude-no", "opus", { supportsStructuredOutput: false }),
      claude("claude-silent", "opus", { supportsStructuredOutput: undefined }),
    ]);

    expect(stored.map((model) => model.id)).toEqual(["claude-yes"]);
  });

  it("leads with the newest active model of each line, in the listed order", () => {
    const stored = arrangeStoredModels(ConnectionTypes.ANTHROPIC, [
      claude("opus-new-deprecated", "opus", {
        lifecycle: ModelLifecycles.DEPRECATED,
      }),
      claude("opus-new", "opus"),
      claude("sonnet-new", "sonnet"),
      claude("opus-old", "opus"),
      claude("no-line", undefined),
      claude("sonnet-old", "sonnet"),
    ]);

    expect(
      stored.map(({ id, rank, isLead }) => ({ id, rank, isLead })),
    ).toEqual([
      { id: "opus-new-deprecated", rank: 0, isLead: false },
      { id: "opus-new", rank: 1, isLead: true },
      { id: "sonnet-new", rank: 2, isLead: true },
      { id: "opus-old", rank: 3, isLead: false },
      { id: "no-line", rank: 4, isLead: false },
      { id: "sonnet-old", rank: 5, isLead: false },
    ]);
  });

  it("never stores a retired model", () => {
    const stored = arrangeStoredModels(ConnectionTypes.ANTHROPIC, [
      claude("gone", "opus", { lifecycle: ModelLifecycles.RETIRED }),
      claude("here", "opus"),
    ]);

    expect(stored.map((model) => model.id)).toEqual(["here"]);
  });

  it("carries the name, the dates, the line and the lifecycle", () => {
    const stored = arrangeStoredModels(ConnectionTypes.ANTHROPIC, [
      claude("claude-a", "haiku", {
        displayName: "Claude A",
        releasedAt: "2026-01-01T00:00:00.000Z",
        retiresAt: "2027-01-01T00:00:00.000Z",
        lifecycle: ModelLifecycles.DEPRECATED,
      }),
    ]);

    expect(stored).toEqual([
      {
        id: "claude-a",
        displayName: "Claude A",
        releasedAt: "2026-01-01T00:00:00.000Z",
        retiresAt: "2027-01-01T00:00:00.000Z",
        line: "haiku",
        lifecycle: ModelLifecycles.DEPRECATED,
        rank: 0,
        isLead: false,
      },
    ]);
  });
});

describe("arranging OpenRouter's models for the store", () => {
  it("keeps the structured output models and leads with the first ten", () => {
    const listed: ProviderModel[] = Array.from({ length: 14 }, (_, index) => ({
      id: `author/model-${String(index)}`,
      supportsStructuredOutput: index !== 1,
    }));

    const stored = arrangeStoredModels(ConnectionTypes.OPENROUTER, listed);

    expect(stored).toHaveLength(13);
    expect(stored[1]?.id).toBe("author/model-2");
    expect(stored.filter((model) => model.isLead)).toHaveLength(
      OPENROUTER_LEAD_COUNT,
    );
    expect(stored[OPENROUTER_LEAD_COUNT - 1]?.isLead).toBe(true);
    expect(stored[OPENROUTER_LEAD_COUNT]?.isLead).toBe(false);
    expect(stored.map((model) => model.rank)).toEqual(
      Array.from({ length: 13 }, (_, index) => index),
    );
  });
});

describe("arranging OpenAI's models for the store", () => {
  it("keeps every model, newest first, with no lead group", () => {
    const stored = arrangeStoredModels(ConnectionTypes.OPENAI, [
      { id: "gpt-old", releasedAt: "2024-01-01T00:00:00.000Z" },
      { id: "gpt-undated" },
      { id: "gpt-new-b", releasedAt: "2026-01-01T00:00:00.000Z" },
      { id: "gpt-new-a", releasedAt: "2026-01-01T00:00:00.000Z" },
    ]);

    expect(
      stored.map(({ id, rank, isLead }) => ({ id, rank, isLead })),
    ).toEqual([
      { id: "gpt-new-a", rank: 0, isLead: false },
      { id: "gpt-new-b", rank: 1, isLead: false },
      { id: "gpt-old", rank: 2, isLead: false },
      { id: "gpt-undated", rank: 3, isLead: false },
    ]);
  });
});

describe("a provider that lists one id twice", () => {
  it("stores the id once, at its first place", () => {
    const stored = arrangeStoredModels(ConnectionTypes.OPENROUTER, [
      { id: "a/one", supportsStructuredOutput: true },
      { id: "b/two", supportsStructuredOutput: true },
      { id: "a/one", supportsStructuredOutput: true },
    ]);

    expect(stored.map((model) => model.id)).toEqual(["a/one", "b/two"]);
  });
});

describe("a provider's text the store cannot hold", () => {
  const TOO_LONG = "m".repeat(STORED_MODEL_TEXT_MAX_LENGTH + 1);

  it.each([
    ["an empty id", ""],
    ["an id with a NUL in it", "gpt-\u0000-a"],
    ["an id with a line break in it", "gpt-a\nb"],
    ["an id with half of a character pair in it", "gpt-\ud800"],
    ["an id over the length the store keeps", TOO_LONG],
  ])("leaves out a model with %s", (_case, id) => {
    const stored = arrangeStoredModels(ConnectionTypes.OPENAI, [
      { id },
      { id: "gpt-kept" },
    ]);

    expect(stored.map((model) => model.id)).toEqual(["gpt-kept"]);
  });

  it.each([
    ["a control character", "Claude\u0000Opus"],
    ["more characters than the store keeps", TOO_LONG],
  ])("keeps the model and leaves out a name or line with %s", (_case, text) => {
    const [stored] = arrangeStoredModels(ConnectionTypes.ANTHROPIC, [
      claude("claude-kept", text, { displayName: text }),
    ]);

    expect(stored).toMatchObject({ id: "claude-kept", isLead: false });
    expect(stored?.displayName).toBeUndefined();
    expect(stored?.line).toBeUndefined();
  });

  it("stores no more models than the most one provider may list", () => {
    const listed = Array.from(
      { length: STORED_MODELS_MAX + 1 },
      (_, place) => ({
        id: `gpt-${String(place)}`,
      }),
    );

    const stored = arrangeStoredModels(ConnectionTypes.OPENAI, listed);

    expect(stored).toHaveLength(STORED_MODELS_MAX);
  });
});
