import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@web/components/Checkbox";
import { KnobDefault } from "../../KnobDefault";
import { SaveOutcome } from "../../SaveOutcome";
import { SettingRow } from "../../SettingRow";
import type { SwitchKnobRow, SwitchKnobSpec } from "../types";
import styles from "./KnobSwitchRow.module.scss";

export interface KnobSwitchRowProps {
  spec: SwitchKnobSpec;
  row: SwitchKnobRow;
  /** The config file's dotted key still set for this key, which is no longer read. */
  leftover: string | undefined;
  /** The panel's one save is busy. */
  busy: boolean;
}

/**
 * A knob that is on or off, saved the moment it changes. Not set reads as
 * mixed. A refused save puts the box back and says why beside it. Save
 * shows only when a stale refusal's Review leaves the Operator's value in
 * the box to save.
 */
export function KnobSwitchRow({
  spec,
  row,
  leftover,
  busy,
}: KnobSwitchRowProps) {
  const { t } = useTranslation();
  const boxId = useId();
  const hintId = useId();
  const problemId = useId();
  const label = t(spec.labelKey);
  const describedBy =
    row.problem === undefined ? hintId : `${hintId} ${problemId}`;
  const onDismiss = row.dismissable ? row.dismiss : undefined;

  function change(checked: boolean): void {
    if (!busy) {
      row.commit(checked);
    }
  }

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
            dirty={row.dirty && !row.sending}
            problem={row.problem}
            problemId={problemId}
            savable
            saved={row.saved}
            saveRef={row.saveRef}
            sending={false}
            stale={row.stale}
            onCancel={row.cancel}
            onDismiss={onDismiss}
            onKeep={row.keepTheirs}
            onReview={row.reviewOwn}
          />
        }
        controlId={boxId}
        hint={t(spec.hintKey)}
        hintId={hintId}
        label={label}
        leftover={leftover}
      >
        <div className={styles["controls"]}>
          <Checkbox
            checked={row.draft === true}
            describedBy={describedBy}
            id={boxId}
            indeterminate={row.draft === undefined}
            inputRef={row.controlRef}
            onChange={change}
          />
          <KnobDefault
            atDefault={row.atDefault}
            busy={busy || row.sending}
            label={label}
            marksDefault
            onUseDefault={row.restoreDefault}
          />
        </div>
      </SettingRow>
    </form>
  );
}
