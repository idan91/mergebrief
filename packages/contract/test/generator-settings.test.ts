import { SaveEffects } from "types/instance-settings";
import { describe, expect, it } from "vitest";
import { decideGeneratorEffect } from "../src/index";

const OPUS = { provider: "anthropic", model: "claude-opus-5-5" } as const;

describe("decideGeneratorEffect", () => {
  it("calls a changed provider loosening", () => {
    expect(
      decideGeneratorEffect(OPUS, { provider: "openai", model: "gpt-5.2" }),
    ).toBe(SaveEffects.LOOSENING);
  });

  it("calls a changed model loosening", () => {
    expect(
      decideGeneratorEffect(OPUS, {
        provider: "anthropic",
        model: "claude-sonnet-5-5",
      }),
    ).toBe(SaveEffects.LOOSENING);
  });

  it("calls a model set or cleared loosening", () => {
    expect(decideGeneratorEffect({ provider: "anthropic" }, OPUS)).toBe(
      SaveEffects.LOOSENING,
    );
    expect(decideGeneratorEffect(OPUS, { provider: "anthropic" })).toBe(
      SaveEffects.LOOSENING,
    );
  });

  it("calls a change of effort alone neither", () => {
    expect(decideGeneratorEffect(OPUS, { ...OPUS, effort: "high" })).toBe(
      SaveEffects.NEITHER,
    );
    expect(decideGeneratorEffect({ ...OPUS, effort: "low" }, OPUS)).toBe(
      SaveEffects.NEITHER,
    );
  });

  it("calls an unchanged choice neither", () => {
    expect(decideGeneratorEffect(OPUS, { ...OPUS })).toBe(SaveEffects.NEITHER);
  });
});
