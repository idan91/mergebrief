import { describe, expect, it } from "vitest";
import { loadGeneratorConfigFile } from "../src/config/loader";
import { validateSpendBlock } from "../src/config/spendPolicy";
import { expectErr, expectOk, writeConfigFile } from "./helpers";

describe("validateSpendBlock", () => {
  it("parses maxGenerationsPerDay", () => {
    const result = validateSpendBlock({ maxGenerationsPerDay: 50 });
    expectOk(result);
    expect(result.value.maxGenerationsPerDay).toBe(50);
  });

  it("defaults to 300 a day when the block names no cap", () => {
    const result = validateSpendBlock({});
    expectOk(result);
    expect(result.value.maxGenerationsPerDay).toBe(300);
  });

  it("reads unlimited as uncapped", () => {
    const result = validateSpendBlock({ maxGenerationsPerDay: "unlimited" });
    expectOk(result);
    expect(result.value.maxGenerationsPerDay).toBeNull();
  });

  it.each([0, -1, 2.5, "Unlimited", "none", null])(
    "refuses %s as the cap and names the field",
    (cap) => {
      const result = validateSpendBlock({ maxGenerationsPerDay: cap });
      expectErr(result);
      const text = result.error.issues.join("; ");
      expect(text).toBe(
        'spend: "maxGenerationsPerDay": must be a positive whole number or "unlimited"',
      );
    },
  );

  it("refuses an unknown key by name", () => {
    const result = validateSpendBlock({ dailyGenerationCap: 50 });
    expectErr(result);
    const text = result.error.issues.join("; ");
    expect(text).toContain("unrecognized key");
    expect(text).toContain("dailyGenerationCap");
  });

  it("redacts a credential-shaped stray key in the issue text", () => {
    const result = validateSpendBlock({ "sk-or-v1-abc123def456": 3 });
    expectErr(result);
    const text = result.error.issues.join("; ");
    expect(text).toContain("(redacted)");
    expect(text).not.toContain("sk-or-v1-abc123def456");
  });
});

describe("the spend block inside the instance config file", () => {
  it("loads alongside the generator block", () => {
    const path = writeConfigFile(
      [
        "generator:",
        "  provider: anthropic",
        "spend:",
        "  maxGenerationsPerDay: 40",
        "",
      ].join("\n"),
    );
    const result = loadGeneratorConfigFile(path);
    expectOk(result);
    expect(result.value.spend).toEqual({ maxGenerationsPerDay: 40 });
  });

  it("defaults to 300 a day when the block is absent", () => {
    const path = writeConfigFile("generator:\n  provider: anthropic\n");
    const result = loadGeneratorConfigFile(path);
    expectOk(result);
    expect(result.value.spend).toEqual({ maxGenerationsPerDay: 300 });
  });

  it("refuses the whole file when the spend block is invalid", () => {
    const path = writeConfigFile(
      "generator:\n  provider: anthropic\nspend:\n  maxGenerationsPerDay: 0\n",
    );
    const result = loadGeneratorConfigFile(path);
    expect(result.ok).toBe(false);
  });
});
