import { expect, it } from "vitest";
import { formatCost } from "@web/utils/format-cost";
import { parseCost, parseCount } from "./utils";

it.each([
  ["0", 0],
  ["0.000001", 1],
  ["1.01", 1010000],
  ["9007199254.74099", 9007199254740990],
  ["9007199254.740991", Number.MAX_SAFE_INTEGER],
] as const)("preserves the exact cost of %s", (text, micros) => {
  expect(formatCost(micros)).toBe(text);
  expect(parseCost(text)).toEqual({ ok: true, value: micros });
});

it.each(["", ".", "1.2.3", "-1", "3e2", "0.0000001", "9007199254.740992"])(
  "rejects a cost of '%s' without rounding or truncating it",
  (text) => {
    expect(parseCost(text).ok).toBe(false);
  },
);

it("accepts zero and rejects counts outside the safe integer range", () => {
  expect(parseCount("0")).toEqual({ ok: true, value: 0 });
  expect(parseCount("9007199254740992").ok).toBe(false);
});
