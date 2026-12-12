import type { KnobSpec } from "../knob-save/types";
import type { PresentKey } from "../types";
import type { SavedValue } from "../value-save/types";
import { AdvancedRowKinds, type AdvancedRow, type KnobEditor } from "./types";

/** The knob's value as the read holds it; absent when the read sent no such key, or a value this bundle cannot read. */
export function readKnob<Draft, Value>(
  spec: KnobSpec<Draft, Value>,
  rows: readonly PresentKey[],
): SavedValue<Value | undefined> | undefined {
  const present = rows.find((row) => row.configKey === spec.configKey);
  return present === undefined
    ? undefined
    : spec.codec.readValue([present.entry]);
}

/** Each present key as the row it draws: its editor where one reads the value, its read-only row otherwise. */
export function listAdvancedRows(
  rows: readonly PresentKey[],
  editors: readonly KnobEditor[],
): readonly AdvancedRow[] {
  return rows.map(({ configKey, entry }) => {
    const editor = editors.find((one) => one.configKey === configKey);
    return editor === undefined
      ? { kind: AdvancedRowKinds.READ_ONLY, configKey, entry }
      : { ...editor, entry };
  });
}

/** A row in the disclosure needs the Operator: an edit, a save on the wire, or a refusal. */
export function isAnyRowHeld(rows: readonly AdvancedRow[]): boolean {
  return rows.some(
    (row) => row.kind !== AdvancedRowKinds.READ_ONLY && row.row.held,
  );
}
