import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DailyCap } from "types";

import { Checkbox } from "@web/components/Checkbox";
import { NumberField, NumberKeypads } from "../NumberField";
import { SaveOutcome } from "../SaveOutcome";
import { SettingRow } from "../SettingRow";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { useDailyCapEditorFacade } from "./useDailyCapEditorFacade";
import styles from "./DailyCapEditor.module.scss";

export interface DailyCapEditorProps {
  /** The cap as the config read holds it, with the read's revision. */
  saved: ValueReading<DailyCap>;
  /** The config file's dotted key still set for the cap, which is no longer read. */
  leftover: string | undefined;
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

/** The daily cap as a row an Operator edits: a number of runs a day, or a ticked box for no cap. Enter in the field saves. */
export function DailyCapEditor({
  saved,
  leftover,
  saver,
  refreshConfig,
}: DailyCapEditorProps) {
  const { t } = useTranslation();
  const fieldId = useId();
  const hintId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const checkboxRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const row = useDailyCapEditorFacade({
    saved,
    saver,
    refreshConfig,
    fieldRef,
    checkboxRef,
    saveRef,
  });
  const problem = row.invalid ? t("instance.dailyCap.invalid") : undefined;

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
            busy={saver.busy}
            dirty={row.dirty}
            problem={row.problem}
            savable={!row.invalid}
            saved={row.saved}
            saveRef={saveRef}
            sending={row.sending}
            stale={row.stale}
            onCancel={row.cancel}
            onKeep={row.keepTheirs}
            onReview={row.reviewOwn}
          />
        }
        controlId={fieldId}
        hint={t("instance.dailyCap.hint")}
        hintId={hintId}
        label={t("instance.key.dailyCap")}
        leftover={leftover}
      >
        <div className={styles["controls"]}>
          <NumberField
            disabled={row.draft.unlimited}
            hintId={hintId}
            id={fieldId}
            keypad={NumberKeypads.WHOLE}
            problem={problem}
            ref={fieldRef}
            unit={t("instance.dailyCap.unit")}
            value={row.draft.text}
            onEdit={row.editText}
          />
          <Checkbox
            checked={row.draft.unlimited}
            inputRef={checkboxRef}
            onChange={row.setUnlimited}
          >
            {t("instance.dailyCap.unlimited")}
          </Checkbox>
        </div>
      </SettingRow>
    </form>
  );
}
