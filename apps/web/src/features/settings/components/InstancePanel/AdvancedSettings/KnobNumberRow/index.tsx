import { useId } from "react";
import { useTranslation } from "react-i18next";

import { KnobDefault } from "../../KnobDefault";
import type { NumberKnobSpec } from "../../knob-save/types";
import { NumberField } from "../../NumberField";
import { SaveOutcome } from "../../SaveOutcome";
import { SettingRow } from "../../SettingRow";
import type { NumberKnobRow as NumberKnobRowState } from "../types";
import styles from "./KnobNumberRow.module.scss";

export interface KnobNumberRowProps {
  spec: NumberKnobSpec;
  row: NumberKnobRowState;
  /** The config file's dotted key still set for this key, which is no longer read. */
  leftover: string | undefined;
  /** The panel's one save is busy. */
  busy: boolean;
}

/** A knob typed as a number, in the unit its row names. The rule shows as the text breaks it; Enter in the field saves. */
export function KnobNumberRow({
  spec,
  row,
  leftover,
  busy,
}: KnobNumberRowProps) {
  const { t } = useTranslation();
  const fieldId = useId();
  const hintId = useId();
  const label = t(spec.labelKey);
  const problem = row.invalid ? t(spec.rule.key, spec.rule.values) : undefined;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        row.submit();
      }}
    >
      <SettingRow
        below={
          <SaveOutcome
            busy={busy}
            dirty={row.dirty}
            problem={row.problem}
            savable={!row.invalid}
            saved={row.saved}
            saveRef={row.saveRef}
            sending={row.sending}
            stale={row.stale}
            onCancel={row.cancel}
            onKeep={row.keepTheirs}
            onReview={row.reviewOwn}
          />
        }
        controlId={fieldId}
        hint={t(spec.hintKey)}
        hintId={hintId}
        label={label}
        leftover={leftover}
      >
        <div className={styles["controls"]}>
          <NumberField
            hintId={hintId}
            id={fieldId}
            keypad={spec.keypad}
            problem={problem}
            ref={row.controlRef}
            unit={t(spec.unitKey)}
            value={row.draft}
            onEdit={row.edit}
          />
          <KnobDefault
            atDefault={row.atDefault}
            busy={busy}
            label={label}
            marksDefault
            onUseDefault={row.restoreDefault}
          />
        </div>
      </SettingRow>
    </form>
  );
}
