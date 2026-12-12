import { describe, expect, it } from "vitest";
import { wireIdSchema, wireRevisionSchema } from "./wire-bounds";

describe("wireIdSchema", () => {
  it("reads decimal digits as a bigint", () => {
    expect(wireIdSchema.parse("4100")).toBe(4100n);
  });

  it("takes the largest id a row can hold and refuses the next", () => {
    expect(wireIdSchema.parse("9223372036854775807")).toBe(
      9_223_372_036_854_775_807n,
    );
    expect(wireIdSchema.safeParse("9223372036854775808").success).toBe(false);
  });

  it.each(["0", "007", "-1", "1.5", "1e3", " 12", "", "0x10"])(
    "refuses %j",
    (raw) => {
      expect(wireIdSchema.safeParse(raw).success).toBe(false);
    },
  );

  it("refuses a number, so a large id never loses digits in JSON", () => {
    expect(wireIdSchema.safeParse(4100).success).toBe(false);
  });
});

describe("wireRevisionSchema", () => {
  it("reads a fresh instance's revision 0", () => {
    expect(wireRevisionSchema.parse("0")).toBe(0n);
  });

  it("reads a later revision", () => {
    expect(wireRevisionSchema.parse("12")).toBe(12n);
  });

  it("refuses a missing revision", () => {
    expect(wireRevisionSchema.safeParse(undefined).success).toBe(false);
  });
});
