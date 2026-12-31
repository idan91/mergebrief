import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  countChangedLines,
  isHugeSpan,
  readDeltaLimit,
  readNarrativeLimit,
  readRatioProbe,
} from "brief-core";
import { loadPairCases } from "../eval/pairs";
import {
  boundComparisonSpend,
  comparePermittedResults,
} from "../eval/comparison-probe";
import { makeBrief } from "./eval-fixtures";

const ROOT = fileURLToPath(new URL("../eval/pair-cases", import.meta.url));

describe("default ratio counterfactual", () => {
  it("requires the same usable answer at send and first view", () => {
    expect(comparePermittedResults("a", "a")).toBe("same");
    expect(comparePermittedResults("a", "b")).toBe("different");
    expect(comparePermittedResults("a", null)).toBe("unavailable");
    expect(comparePermittedResults(undefined, "a")).toBe("unknown");
  });

  it("bounds every attempt across all distinct Checkpoints", () => {
    const attempt = {
      input: 4000,
      schema: 1000,
      output: 500,
      reasoning: 500,
      reads: 0,
      sends: 2,
      price: { inputPerMTok: 1, outputPerMTok: 5 },
    };
    expect(boundComparisonSpend([attempt, attempt, attempt])).toBeCloseTo(0.06);
    expect(
      boundComparisonSpend([attempt, { ...attempt, reasoning: undefined }]),
    ).toBeUndefined();
    expect(
      boundComparisonSpend([attempt, { ...attempt, reads: 1 }]),
    ).toBeUndefined();
  });

  it.each([
    ["pair-intent-transition", 12, 16],
    ["pair-risk-remove", 10, 6],
    ["pair-subtractive", 14, 4],
  ] as const)(
    "checks both rendered requests for %s",
    async (name, changed, total) => {
      const cases = await loadPairCases(ROOT, name);
      if (!cases.ok || !cases.value[0]) {
        throw new Error(name);
      }
      const { fixture } = cases.value[0];
      const { base, revised, filteredSpan } = fixture;
      const { locator, meta, links } = revised.pr;
      const size = meta.files.reduce(
        (sum, file) => sum + file.additions + file.deletions,
        0,
      );
      expect(size).toBe(total);
      expect(countChangedLines(filteredSpan)).toBe(changed);
      expect(isHugeSpan(changed, total)).toBe(true);
      const input = {
        locator,
        meta,
        links,
        headSha: revised.commitRange.head,
        incrementalDiff: filteredSpan,
      };
      const baselineSha = base.commitRange.head;
      const delta = readDeltaLimit({
        ...input,
        baselineSha,
        baselineIndex: null,
        headIndex: 2,
      });
      const narrative = readNarrativeLimit({
        ...input,
        prevHeadSha: baselineSha,
        prevIndex: 1,
        headIndex: 2,
        brief: makeBrief(),
      });
      expect(
        readRatioProbe(filteredSpan, changed, true, delta === undefined),
      ).toBe("input-fits");
      expect(
        readRatioProbe(filteredSpan, changed, true, narrative === undefined),
      ).toBe("input-fits");
    },
  );
});
