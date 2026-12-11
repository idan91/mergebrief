import { describe, expect, it } from "vitest";
import type { GeneratorConfig } from "../src/config/generator-config";
import {
  describeLeftoverLines,
  describeOtherGeneratorLines,
} from "../src/config/leftover-lines";

const KEY_FILE: GeneratorConfig = {
  provider: "anthropic",
  apiKeyEnv: "MY_PROVIDER_KEY",
};
const NO_READ = { readTypes: new Set<string>(), liveTypes: new Set<string>() };
const STORED_ANTHROPIC = { provider: "anthropic", model: undefined } as const;

describe("describeLeftoverLines", () => {
  it("leaves out a Connection's variable line before its type was read", () => {
    const fileKeys = new Set(["generator.apiKeyEnv", "contextSources.notion"]);

    expect(describeLeftoverLines(fileKeys, KEY_FILE, NO_READ)).toEqual([]);
  });

  it("names a moved line that names no variable whatever was read", () => {
    const fileKeys = new Set(["generator.effort"]);

    expect(describeLeftoverLines(fileKeys, KEY_FILE, NO_READ)).toEqual([
      expect.stringContaining("generator.effort moved to Instance settings"),
    ]);
  });

  it("says the Connection holds the key once the type was read and is live", () => {
    const state = {
      readTypes: new Set(["anthropic"]),
      liveTypes: new Set(["anthropic"]),
    };

    const lines = describeLeftoverLines(
      new Set(["generator.apiKeyEnv"]),
      KEY_FILE,
      state,
    );

    expect(lines).toEqual([
      expect.stringContaining("the provider's Connection holds its key"),
    ]);
  });

  it("says no Connection holds a secret when the read sealed nothing", () => {
    const state = {
      readTypes: new Set(["jira"]),
      liveTypes: new Set<string>(),
    };

    const lines = describeLeftoverLines(
      new Set(["contextSources.jira"]),
      KEY_FILE,
      state,
    );

    expect(lines).toEqual([
      expect.stringContaining("no jira Connection holds a secret"),
    ]);
    expect(lines[0]).toContain("Connections page");
  });
});

describe("describeOtherGeneratorLines", () => {
  it("names nothing while the file names the stored provider and model", () => {
    const fileKeys = new Set(["generator.provider", "generator.model"]);
    const file: GeneratorConfig = {
      provider: "anthropic",
      model: "claude-opus-5-5",
    };

    const lines = describeOtherGeneratorLines(fileKeys, file, {
      provider: "anthropic",
      model: "claude-opus-5-5",
    });

    expect(lines).toEqual([]);
  });

  it("names another provider, the file-only lines it stops and both ways out", () => {
    const fileKeys = new Set(["generator.provider", "generator.baseUrl"]);
    const file: GeneratorConfig = {
      provider: "openai",
      model: "gpt-5",
      baseUrl: "https://gateway.example.test/v1",
    };

    const lines = describeOtherGeneratorLines(fileKeys, file, STORED_ANTHROPIC);

    expect(lines).toEqual([
      "generator.provider names openai while Instance settings run anthropic, so generator.baseUrl is not read while it does; set generator.provider and generator.model in mergebrief.config.yaml to the ones Instance settings run, or delete the whole generator block",
    ]);
  });

  it("names another model without its text, and both ways out", () => {
    const fileKeys = new Set(["generator.model"]);
    const file: GeneratorConfig = {
      provider: "anthropic",
      model: "claude-sonnet-5-5",
    };

    const lines = describeOtherGeneratorLines(fileKeys, file, STORED_ANTHROPIC);

    expect(lines).toEqual([
      "generator.model names another model than Instance settings run, which decide the model; set generator.model in mergebrief.config.yaml to the one Instance settings run, or delete the whole generator block",
    ]);
  });

  it("names a provider and model once each, never asking for a removal", () => {
    const fileKeys = new Set(["generator.provider", "generator.model"]);
    const file: GeneratorConfig = { provider: "openai", model: "gpt-5" };

    const lines = describeOtherGeneratorLines(fileKeys, file, STORED_ANTHROPIC);

    expect(lines).toEqual([
      expect.stringContaining("generator.provider names openai"),
      expect.stringContaining("generator.model names another model"),
    ]);
    for (const line of lines) {
      expect(line).not.toContain("remove the line");
      expect(line).not.toContain("no longer read");
      expect(line).not.toContain("gpt-5");
    }
  });

  it("leaves a provider the file does not set to the zero-config default", () => {
    const file: GeneratorConfig = { provider: "claude-code" };

    expect(
      describeOtherGeneratorLines(new Set(), file, STORED_ANTHROPIC),
    ).toEqual([]);
  });
});
