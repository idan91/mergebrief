import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { NumberField, NumberKeypads } from "../NumberField";
import { SaveOutcome } from "../SaveOutcome";
import { SettingRow } from "../SettingRow";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { useDraftWaitEditorFacade } from "./useDraftWaitEditorFacade";
import type { DraftWait } from "./utils";

export interface DraftWaitEditorProps {
  /** The wait as the config read holds it, with the read's revision. */
  saved: ValueReading<DraftWait>;
  /** The config file's dotted key still set for the wait, which is no longer read. */
  leftover: string | undefined;
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

/** The draft wait as a row an Operator edits: a number of seconds, or an empty field for no wait. Enter in the field saves. */
export function DraftWaitEditor({
  saved,
  leftover,
  saver,
  refreshConfig,
}: DraftWaitEditorProps) {
  const { t } = useTranslation();
  const fieldId = useId();
  const hintId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const row = useDraftWaitEditorFacade({
    saved,
    saver,
    refreshConfig,
    fieldRef,
    saveRef,
  });
  const problem = row.invalid ? t("instance.draftWait.invalid") : undefined;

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
        hint={t("instance.draftWait.hint")}
        hintId={hintId}
        label={t("instance.draftWait.label")}
        leftover={leftover}
      >
        <NumberField
          hintId={hintId}
          id={fieldId}
          keypad={NumberKeypads.DECIMAL}
          problem={problem}
          ref={fieldRef}
          unit={t("instance.draftWait.unit")}
          value={row.draft}
          onEdit={row.edit}
        />
      </SettingRow>
    </form>
  );
}
