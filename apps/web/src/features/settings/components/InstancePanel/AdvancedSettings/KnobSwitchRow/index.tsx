import { useTranslation } from "react-i18next";

import { KnobDefault } from "../../KnobDefault";
import { SwitchRow } from "../../SwitchRow";
import type { SwitchKnobRow, SwitchKnobSpec } from "../types";

export interface KnobSwitchRowProps {
  spec: SwitchKnobSpec;
  row: SwitchKnobRow;
  /** The panel's one save is busy. */
  busy: boolean;
}

/** A knob that is on or off, with the way back to its default beside the box. */
export function KnobSwitchRow({ spec, row, busy }: KnobSwitchRowProps) {
  const { t } = useTranslation();
  const label = t(spec.labelKey);

  return (
    <SwitchRow busy={busy} hint={t(spec.hintKey)} label={label} row={row}>
      <KnobDefault
        atDefault={row.atDefault}
        busy={busy || row.sending}
        label={label}
        marksDefault
        onUseDefault={row.restoreDefault}
      />
    </SwitchRow>
  );
}
