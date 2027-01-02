import { describe, expect, it } from "vitest";
import { loadGeneratorConfigFile } from "../src/config/loader";
import { validateOperatorsBlock } from "../src/config/operators";
import { expectErr, writeConfigFile } from "./helpers";

describe("validateOperatorsBlock", () => {
  it("parses a list of GitHub user ids", () => {
    const result = validateOperatorsBlock([583231, 9919]);

    expect(result).toEqual({ ok: true, value: new Set([583231n, 9919n]) });
  });

  it("reads an empty list as nobody", () => {
    const result = validateOperatorsBlock([]);

    expect(result).toEqual({ ok: true, value: new Set() });
  });

  it("refuses a login in place of an id", () => {
    const result = validateOperatorsBlock(["dana"]);

    expectErr(result);
    expect(result.error.issues.join("; ")).toContain("operators: 0:");
  });

  it("refuses a non-positive or fractional id", () => {
    for (const id of [0, -4, 12.5]) {
      expect(validateOperatorsBlock([id]).ok).toBe(false);
    }
  });

  it("refuses a block that is not a list", () => {
    expect(validateOperatorsBlock({ ids: [1] }).ok).toBe(false);
  });
});

describe("the operators block inside the instance config file", () => {
  it("lets the full loader boot with the key present", () => {
    const path = writeConfigFile(
      "generator:\n  provider: anthropic\noperators:\n  - 583231\n",
    );

    expect(loadGeneratorConfigFile(path).ok).toBe(true);
  });

  it("refuses a bare operators key with no list under it", () => {
    const path = writeConfigFile(
      "generator:\n  provider: anthropic\noperators:\n",
    );

    expect(loadGeneratorConfigFile(path).ok).toBe(false);
  });
});
