import { useState } from "react";
import type { SizeMeasure } from "types";

import type { ConditionValues } from "../../types";
import type { BoundEnd } from "./types";
import { readBound, withBound, writeBound } from "./utils";

type FieldKey = `${SizeMeasure}.${BoundEnd}`;

/**
 * The six bound fields. Each keeps its text as typed; a whole number or an
 * empty field moves the size at once, and other text stays in its field
 * under the reason, leaving the size as it was.
 */
export function useSizeEditorFacade(
  size: ConditionValues["size"],
  onChange: (size: ConditionValues["size"]) => void,
) {
  const [typed, setTyped] = useState<
    Readonly<Partial<Record<FieldKey, string>>>
  >({});

  function readText(measure: SizeMeasure, end: BoundEnd): string {
    return typed[`${measure}.${end}`] ?? writeBound(size[measure][end]);
  }

  function isRefused(measure: SizeMeasure, end: BoundEnd): boolean {
    return !readBound(readText(measure, end)).ok;
  }

  function edit(measure: SizeMeasure, end: BoundEnd, text: string): void {
    setTyped((current) => ({ ...current, [`${measure}.${end}`]: text }));
    const read = readBound(text);
    if (read.ok) {
      onChange(withBound(size, measure, end, read.bound));
    }
  }

  return { readText, isRefused, edit };
}
