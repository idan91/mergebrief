import { SizeMeasures } from "types";
import { describe, expect, it } from "vitest";

import { EMPTY_DRAFT } from "../../consts";
import { BoundEnds } from "./types";
import {
  holdsRefusedBound,
  readBound,
  readSizeText,
  typeSizeText,
  withBound,
  writeBound,
} from "./utils";

describe("readBound", () => {
  it("reads empty as no bound and digits as a whole number", () => {
    expect(readBound("  ")).toEqual({ ok: true, bound: undefined });
    expect(readBound(" 400 ")).toEqual({ ok: true, bound: 400 });
    expect(readBound("0")).toEqual({ ok: true, bound: 0 });
  });

  it("refuses a fraction, a sign or words", () => {
    expect(readBound("1.5")).toEqual({ ok: false });
    expect(readBound("-3")).toEqual({ ok: false });
    expect(readBound("ten")).toEqual({ ok: false });
  });
});

describe("withBound", () => {
  it("sets one end and clears it again", () => {
    const { size } = EMPTY_DRAFT.values;
    const measure = SizeMeasures.ADDITIONS;

    const set = withBound(size, measure, BoundEnds.MAX, 50);
    const both = withBound(set, measure, BoundEnds.MIN, 5);

    expect(both[measure]).toEqual({ min: 5, max: 50 });
    expect(withBound(both, measure, BoundEnds.MAX, undefined)[measure]).toEqual(
      {
        min: 5,
      },
    );
    expect(writeBound(both[measure].max)).toBe("50");
    expect(writeBound(undefined)).toBe("");
  });
});

describe("typeSizeText", () => {
  it("keeps the last whole number while the field holds other text", () => {
    const measure = SizeMeasures.CHANGED_LINES;
    const empty = EMPTY_DRAFT.values;

    const one = typeSizeText(empty, measure, BoundEnds.MAX, "1");
    const comma = typeSizeText(one, measure, BoundEnds.MAX, "1,000");
    const whole = typeSizeText(comma, measure, BoundEnds.MAX, "1000");

    expect(comma.size[measure]).toEqual({ max: 1 });
    expect(readSizeText(comma, measure, BoundEnds.MAX)).toBe("1,000");
    expect(holdsRefusedBound(comma.sizeText)).toBe(true);
    expect(whole.size[measure]).toEqual({ max: 1000 });
    expect(holdsRefusedBound(whole.sizeText)).toBe(false);
  });

  it("reads a field nobody typed in from its bound", () => {
    const measure = SizeMeasures.ADDITIONS;
    const size = withBound(EMPTY_DRAFT.values.size, measure, BoundEnds.MIN, 7);

    expect(readSizeText({ size, sizeText: {} }, measure, BoundEnds.MIN)).toBe(
      "7",
    );
  });
});
