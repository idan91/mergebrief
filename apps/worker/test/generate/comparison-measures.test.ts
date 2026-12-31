import { expect, it } from "vitest";
import { calculateVisibilityBound } from "../../src/task/generate/logic/comparison-measures";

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
