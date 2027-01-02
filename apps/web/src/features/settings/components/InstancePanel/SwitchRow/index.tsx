import { useId, type ReactNode } from "react";

import { Checkbox } from "@web/components/Checkbox";
import type { KnobRow } from "../knob-save/types";
import { SaveOutcome } from "../SaveOutcome";
import { SettingRow } from "../SettingRow";
import styles from "./SwitchRow.module.scss";

/** What the row draws and calls of a setting that saves on change; an absent draft is a value not set. */
export interface SwitchRowState extends Pick<
  KnobRow<boolean | undefined, HTMLInputElement>,
  | "draft"
  | "dirty"
  | "saved"
  | "sending"
  | "problem"
  | "dismissable"
  | "stale"
  | "controlRef"
  | "saveRef"
  | "submit"
  | "cancel"
  | "dismiss"
  | "keepTheirs"
  | "reviewOwn"
> {
  readonly commit: (checked: boolean) => void;
}

export interface SwitchRowProps {
  label: string;
  hint: string;
  row: SwitchRowState;
  /** The panel's one save is busy. */
  busy: boolean;
  /** Stands beside the box. */
  children?: ReactNode;
}

/**
 * A setting that is on or off, saved the moment it changes. Not set reads as
 * mixed. A refused save puts the box back and says why beside it. Save
 * shows only when a stale refusal's Review leaves the Operator's value in
 * the box to save.
 */
export function SwitchRow({
  label,
  hint,
  row,
  busy,
  children,
}: SwitchRowProps) {
  const boxId = useId();
  const hintId = useId();
  const problemId = useId();
  const describedBy =
    row.problem === undefined ? hintId : `${hintId} ${problemId}`;
  const onDismiss = row.dismissable ? row.dismiss : undefined;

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
        hint={hint}
        hintId={hintId}
        label={label}
      >
        <div className={styles["controls"]}>
          <Checkbox
            checked={row.draft === true}
            describedBy={describedBy}
            id={boxId}
            indeterminate={row.draft === undefined}
            inputRef={row.controlRef}
            onChange={row.commit}
          />
          {children}
        </div>
      </SettingRow>
    </form>
  );
}
