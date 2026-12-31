import { expect, it } from "vitest";
import {
  calculateVisibilityBound,
  checkComparison,
} from "../../src/task/generate/logic/comparison-measures";

it.each([
  [undefined, 500, 100],
  [200, 500, 300],
  [200, 180, 180],
])(
  "bounds Brief visibility with a hold of %s ms",
  (hold, openedBy, expected) => {
    expect(calculateVisibilityBound(100, hold, openedBy)).toBe(expected);
  },
);

it.each(["failed", "cancelled"])(
  "records a %s spend check without swallowing the error",
  async (expected) => {
    const controller = new AbortController();
    const failure = new Error("spend check failed");
    if (expected === "cancelled") {
      controller.abort(failure);
    }
    const stages: string[] = [];
    const watch = { signal: controller.signal, getObserved: () => undefined };
    const result = checkComparison(
      { watch, measure: (stage) => stages.push(stage) },
      () => Promise.reject(failure),
    );
    await expect(result).rejects.toBe(failure);
    expect(stages).toEqual([expected]);
  },
);
