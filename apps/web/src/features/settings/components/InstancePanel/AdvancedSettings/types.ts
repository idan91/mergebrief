import type { InstanceConfigKey } from "types";

import type { InstanceConfigEntry } from "../../../types";
import type { KnobRow, KnobSpec, NumberKnobSpec } from "../knob-save/types";

/** How an Advanced row draws: a number field, a switch, or the read-only row this bundle falls back to. */
export const AdvancedRowKinds = {
  NUMBER: "number",
  SWITCH: "switch",
  READ_ONLY: "read-only",
} as const;

export type SwitchKnobSpec = KnobSpec<boolean | undefined, boolean>;
export type NumberKnobRow = KnobRow<string, HTMLInputElement>;
export type SwitchKnobRow = KnobRow<boolean | undefined, HTMLInputElement>;

interface AdvancedRowBase {
  readonly configKey: InstanceConfigKey;
}

export interface NumberAdvancedRow extends AdvancedRowBase {
  readonly kind: typeof AdvancedRowKinds.NUMBER;
  readonly spec: NumberKnobSpec;
  readonly row: NumberKnobRow;
}

export interface SwitchAdvancedRow extends AdvancedRowBase {
  readonly kind: typeof AdvancedRowKinds.SWITCH;
  readonly spec: SwitchKnobSpec;
  readonly row: SwitchKnobRow;
}

export interface ReadOnlyAdvancedRow extends AdvancedRowBase {
  readonly kind: typeof AdvancedRowKinds.READ_ONLY;
  readonly entry: InstanceConfigEntry;
}

export type KnobEditor = NumberAdvancedRow | SwitchAdvancedRow;

/** One row the disclosure opens, in the group's key order. */
export type AdvancedRow = KnobEditor | ReadOnlyAdvancedRow;
