import type { SizeBounds } from "generators/trigger-conditions";
import type { SizeMeasure } from "types";

import type { ConditionValues } from "../../types";
import {
  BoundEnds,
  type BoundEnd,
  type SizeValues,
  type TypedBound,
} from "./types";

const WHOLE_NUMBER = /^\d+$/;

/** A field's text as a bound: empty is no bound, a whole number is one, anything else is refused. */
export function readBound(text: string): TypedBound {
  const typed = text.trim();
  if (typed === "") {
    return { ok: true, bound: undefined };
  }
  if (!WHOLE_NUMBER.test(typed)) {
    return { ok: false };
  }
  return { ok: true, bound: Number(typed) };
}

/** Whether any size field holds text the save would refuse. */
export function holdsRefusedBound(
  sizeText: ConditionValues["sizeText"],
): boolean {
  return Object.values(sizeText).some((text) => !readBound(text).ok);
}

/** A bound as its field shows it. */
export function writeBound(bound: number | undefined): string {
  return bound === undefined ? "" : String(bound);
}

function setEnd(
  bounds: SizeBounds,
  end: BoundEnd,
  bound: number | undefined,
): SizeBounds {
  const kept: { min?: number; max?: number } = {};
  const min = end === BoundEnds.MIN ? bound : bounds.min;
  const max = end === BoundEnds.MAX ? bound : bounds.max;
  if (min !== undefined) {
    kept.min = min;
  }
  if (max !== undefined) {
    kept.max = max;
  }
  return kept;
}

/** The size with one end of one measure's bounds replaced; undefined clears it. */
export function withBound(
  size: ConditionValues["size"],
  measure: SizeMeasure,
  end: BoundEnd,
  bound: number | undefined,
): ConditionValues["size"] {
  return { ...size, [measure]: setEnd(size[measure], end, bound) };
}

/** A field's text: as typed, else the bound it sets. */
export function readSizeText(
  values: SizeValues,
  measure: SizeMeasure,
  end: BoundEnd,
): string {
  const typed = values.sizeText[`${measure}.${end}`];
  return typed ?? writeBound(values.size[measure][end]);
}

/** The Size row after one field is typed in; text that is not a whole number leaves its bound as it was. */
export function typeSizeText(
  values: SizeValues,
  measure: SizeMeasure,
  end: BoundEnd,
  text: string,
): SizeValues {
  const read = readBound(text);
  const size = read.ok
    ? withBound(values.size, measure, end, read.bound)
    : values.size;
  return {
    size,
    sizeText: { ...values.sizeText, [`${measure}.${end}`]: text },
  };
}
