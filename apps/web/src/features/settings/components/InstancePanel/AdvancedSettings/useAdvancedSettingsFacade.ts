import { useState } from "react";

import {
  DETAIL_CONCURRENCY_KNOB,
  FORCE_MULTI_CALL_KNOB,
  HARD_TIMEOUT_KNOB,
  HUGE_SPAN_RATIO_KNOB,
  INACTIVITY_TIMEOUT_KNOB,
  KILL_GRACE_KNOB,
  REVISION_NARRATIVE_KNOB,
} from "../knob-save/knobs";
import type { KnobRow, NumberKnobSpec } from "../knob-save/types";
import { useKnobRow } from "../knob-save/useKnobRow";
import type { SettingSaver } from "../setting-save/types";
import type { PresentKey } from "../types";
import type { SavedValue } from "../value-save/types";
import {
  AdvancedRowKinds,
  type KnobEditor,
  type SwitchKnobSpec,
} from "./types";
import { isAnyRowHeld, listAdvancedRows, readKnob } from "./utils";

export interface AdvancedSettingsOptions {
  /** The group's advanced keys the read sent, in order. */
  readonly rows: readonly PresentKey[];
  readonly revision: string;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
}

const NOT_SET: SavedValue<undefined> = { value: undefined };

function toNumberEditor(
  spec: NumberKnobSpec,
  saved: SavedValue<number | undefined> | undefined,
  row: KnobRow<string, HTMLInputElement>,
): readonly KnobEditor[] {
  return saved === undefined
    ? []
    : [{ kind: AdvancedRowKinds.NUMBER, configKey: spec.configKey, spec, row }];
}

function toSwitchEditor(
  spec: SwitchKnobSpec,
  saved: SavedValue<boolean | undefined> | undefined,
  row: KnobRow<boolean | undefined, HTMLInputElement>,
): readonly KnobEditor[] {
  return saved === undefined
    ? []
    : [{ kind: AdvancedRowKinds.SWITCH, configKey: spec.configKey, spec, row }];
}

/**
 * The generator's advanced rows behind one disclosure. Every row keeps its
 * own save while the disclosure is closed, so a draft survives a close; the
 * disclosure will not close while a row needs the Operator, and starts
 * closed on every page load. The CLI timers show only when the read lists
 * them, which it does only where a CLI provider runs.
 */
export function useAdvancedSettingsFacade({
  rows,
  ...shared
}: AdvancedSettingsOptions) {
  const [open, setOpen] = useState(false);

  const concurrencySaved = readKnob(DETAIL_CONCURRENCY_KNOB, rows);
  const ratioSaved = readKnob(HUGE_SPAN_RATIO_KNOB, rows);
  const narrativeSaved = readKnob(REVISION_NARRATIVE_KNOB, rows);
  const multiCallSaved = readKnob(FORCE_MULTI_CALL_KNOB, rows);
  const hardTimeoutSaved = readKnob(HARD_TIMEOUT_KNOB, rows);
  const inactivityTimeoutSaved = readKnob(INACTIVITY_TIMEOUT_KNOB, rows);
  const killGraceSaved = readKnob(KILL_GRACE_KNOB, rows);

  const concurrency = useKnobRow({
    spec: DETAIL_CONCURRENCY_KNOB,
    saved: concurrencySaved ?? NOT_SET,
    ...shared,
  });
  const ratio = useKnobRow({
    spec: HUGE_SPAN_RATIO_KNOB,
    saved: ratioSaved ?? NOT_SET,
    ...shared,
  });
  const narrative = useKnobRow({
    spec: REVISION_NARRATIVE_KNOB,
    saved: narrativeSaved ?? NOT_SET,
    ...shared,
  });
  const multiCall = useKnobRow({
    spec: FORCE_MULTI_CALL_KNOB,
    saved: multiCallSaved ?? NOT_SET,
    ...shared,
  });
  const hardTimeout = useKnobRow({
    spec: HARD_TIMEOUT_KNOB,
    saved: hardTimeoutSaved ?? NOT_SET,
    ...shared,
  });
  const inactivityTimeout = useKnobRow({
    spec: INACTIVITY_TIMEOUT_KNOB,
    saved: inactivityTimeoutSaved ?? NOT_SET,
    ...shared,
  });
  const killGrace = useKnobRow({
    spec: KILL_GRACE_KNOB,
    saved: killGraceSaved ?? NOT_SET,
    ...shared,
  });

  const editors: readonly KnobEditor[] = [
    ...toNumberEditor(DETAIL_CONCURRENCY_KNOB, concurrencySaved, concurrency),
    ...toNumberEditor(HUGE_SPAN_RATIO_KNOB, ratioSaved, ratio),
    ...toSwitchEditor(REVISION_NARRATIVE_KNOB, narrativeSaved, narrative),
    ...toSwitchEditor(FORCE_MULTI_CALL_KNOB, multiCallSaved, multiCall),
    ...toNumberEditor(HARD_TIMEOUT_KNOB, hardTimeoutSaved, hardTimeout),
    ...toNumberEditor(
      INACTIVITY_TIMEOUT_KNOB,
      inactivityTimeoutSaved,
      inactivityTimeout,
    ),
    ...toNumberEditor(KILL_GRACE_KNOB, killGraceSaved, killGrace),
  ];
  const shown = listAdvancedRows(rows, editors);
  const held = isAnyRowHeld(shown);
  const expanded = open || held;

  function toggle(): void {
    if (!held) {
      setOpen(!expanded);
    }
  }

  return {
    rows: shown,
    count: shown.length,
    expanded,
    held,
    busy: shared.saver.busy,
    toggle,
  };
}
