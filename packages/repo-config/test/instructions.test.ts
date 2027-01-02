import { describe, expect, it } from "vitest";
import { RepoInstructionsLimits } from "types/repo-config";
import { RepoConfigOutcomes } from "../src/consts";
import { validateRepoConfig } from "../src/validate";
import { instructionsFile } from "./helpers";

function validate(content: string) {
  return validateRepoConfig({ instructions: instructionsFile(content) });
}

/** instructions.md: no schema, budget check only, carried whole. */
describe("instructions.md validation", () => {
  it("carries the text whole when within budget", () => {
    const content =
      "# Repo instructions\n\nGroup the `db/` tree as one unit.\n";
    const result = validate(content);
    expect(result.instructions?.content).toBe(content);
    expect(result.instructions?.blobSha).toBe("sha-fake");
    expect(result.instructions?.bytes).toBe(Buffer.byteLength(content, "utf8"));
    expect(result.outcomes[0]?.outcome).toBe(RepoConfigOutcomes.APPLIED);
  });

  it("applies at exactly the byte cap and is over-budget one byte past it", () => {
    const at = "x".repeat(RepoInstructionsLimits.MAX_BYTES);
    expect(validate(at).outcomes[0]?.outcome).toBe(RepoConfigOutcomes.APPLIED);

    const over = "x".repeat(RepoInstructionsLimits.MAX_BYTES + 1);
    const result = validate(over);
    expect(result.instructions).toBeUndefined();
    expect(result.outcomes[0]?.outcome).toBe(RepoConfigOutcomes.OVER_BUDGET);
    expect(result.outcomes[0]?.bytesUsed).toBe(
      RepoInstructionsLimits.MAX_BYTES + 1,
    );
    expect(result.outcomes[0]?.bytesBudget).toBe(
      RepoInstructionsLimits.MAX_BYTES,
    );
  });

  it("warns yet stays applied when nearing the cap", () => {
    const content = "x".repeat(
      Math.ceil(RepoInstructionsLimits.MAX_BYTES * 0.85),
    );
    const result = validate(content);
    expect(result.outcomes[0]?.outcome).toBe(RepoConfigOutcomes.APPLIED);
    expect(result.outcomes[0]?.warning).toContain("nearing the cap");
  });

  it("counts UTF-8 bytes, not characters, for multibyte content", () => {
    const content = "🎉".repeat(10); // 10 chars, 40 bytes
    const result = validate(content);
    expect(result.instructions?.bytes).toBe(40);
    expect(result.outcomes[0]?.bytesUsed).toBe(40);
  });

  it("treats multibyte content at the byte cap correctly", () => {
    // 4 bytes each × (budget/4) == exactly the budget in bytes.
    const at = "🎉".repeat(RepoInstructionsLimits.MAX_BYTES / 4);
    expect(validate(at).outcomes[0]?.outcome).toBe(RepoConfigOutcomes.APPLIED);
    const over = `${at}🎉`;
    expect(validate(over).outcomes[0]?.outcome).toBe(
      RepoConfigOutcomes.OVER_BUDGET,
    );
  });
});
