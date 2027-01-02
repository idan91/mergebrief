// The repo-policy case's predicates, validated WITHOUT a generation run: the
// case is unbaselined and costs real spend, so its properties must be proved
// to discriminate before anyone pays for a run. Each one is scored against a
// brief that should pass it and a brief that should fail it.
import { describe, expect, it } from "vitest";
import type { Brief, Chunk } from "brief-core/types";
import { makeBrief, scoreCasePasses } from "./eval-fixtures";

const CASE_ID = "repo-policy-scoped-attribute";
const TYPES_FILE = "src/components/CopyButton/CopyButton.types.ts";
const SCSS_FILE = "src/components/CopyButton/CopyButton.module.scss";

function chunk(file: string, riskSurface: readonly string[]): Chunk {
  return {
    id: `c-${file}`,
    changeGroupId: "g1",
    file,
    concern: "implementation",
    role: "core",
    addedRanges: [],
    removedRanges: [],
    loc: { added: 1, deleted: 0 },
    riskSurface: riskSurface as Chunk["riskSurface"],
  };
}

function briefWith(chunks: readonly Chunk[]): Brief {
  return makeBrief({ chunks: [...chunks] });
}

describe("the repo-policy case", () => {
  it("passes a brief that injects the attribute inside its globs", async () => {
    const brief = briefWith([
      chunk(TYPES_FILE, ["prop-surface"]),
      chunk(SCSS_FILE, ["style-token-drift"]),
    ]);
    const passes = await scoreCasePasses(CASE_ID, brief, [
      "scoped-file-is-chunked",
      "repo-attribute-reaches-the-brief",
      "second-repo-attribute-also-reaches",
      "repo-attribute-stays-inside-its-globs",
    ]);
    expect(passes).toEqual([1, 1, 1, 1]);
  });

  it("fails the second reach property when the scss attribute is absent", async () => {
    const brief = briefWith([
      chunk(TYPES_FILE, ["prop-surface"]),
      chunk(SCSS_FILE, []),
    ]);
    const passes = await scoreCasePasses(CASE_ID, brief, [
      "repo-attribute-reaches-the-brief",
      "second-repo-attribute-also-reaches",
    ]);
    expect(passes).toEqual([1, 0]);
  });

  it("fails the reach property when no repo attribute arrives", async () => {
    const brief = briefWith([chunk(TYPES_FILE, ["cross-service"])]);
    const passes = await scoreCasePasses(CASE_ID, brief, [
      "repo-attribute-reaches-the-brief",
    ]);
    expect(passes).toEqual([0]);
  });

  it("fails the scope property when an attribute lands outside its globs", async () => {
    const brief = briefWith([
      chunk(TYPES_FILE, ["prop-surface"]),
      chunk("src/components/CopyButton/CopyButton.tsx", ["prop-surface"]),
    ]);
    const passes = await scoreCasePasses(CASE_ID, brief, [
      "repo-attribute-stays-inside-its-globs",
    ]);
    expect(passes).toEqual([0]);
  });

  it("fails when a risk token names an attribute nobody declared", async () => {
    const brief = briefWith([chunk(TYPES_FILE, ["prop-surface", "invented"])]);
    const passes = await scoreCasePasses(CASE_ID, brief, [
      "no-invented-attribute-names",
    ]);
    expect(passes).toEqual([0]);
  });

  it("accepts a built-in token beside the declared repo attribute", async () => {
    const brief = briefWith([
      chunk(TYPES_FILE, ["prop-surface", "cross-service"]),
    ]);
    const passes = await scoreCasePasses(CASE_ID, brief, [
      "no-invented-attribute-names",
    ]);
    expect(passes).toEqual([1]);
  });

  it("fails everything when the scoped file is never chunked", async () => {
    const brief = briefWith([chunk("src/index.ts", [])]);
    const passes = await scoreCasePasses(CASE_ID, brief, [
      "scoped-file-is-chunked",
      "repo-attribute-reaches-the-brief",
    ]);
    expect(passes).toEqual([0, 0]);
  });
});
