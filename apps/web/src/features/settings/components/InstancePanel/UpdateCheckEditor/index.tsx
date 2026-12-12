import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@web/components/Checkbox";
import { SaveOutcome } from "../SaveOutcome";
import { SettingRow } from "../SettingRow";
import {
  useUpdateCheckEditorFacade,
  type UpdateCheckEditorOptions,
} from "./useUpdateCheckEditorFacade";
import styles from "./UpdateCheckEditor.module.scss";

export interface UpdateCheckEditorProps extends Omit<
  UpdateCheckEditorOptions,
  "boxRef" | "saveRef"
> {
  /** The config file's dotted key still set for the switch, which is no longer read. */
  leftover: string | undefined;
}

/** Whether the instance asks for new releases, as a box an Operator ticks; it saves on change. Save shows only when a stale refusal's Review leaves the Operator's value to save. */
export function UpdateCheckEditor({
  leftover,
  ...options
}: UpdateCheckEditorProps) {
  const { t } = useTranslation();
  const boxId = useId();
  const hintId = useId();
  const problemId = useId();
  const boxRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const row = useUpdateCheckEditorFacade({ ...options, boxRef, saveRef });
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
            busy={options.saver.busy}
            dirty={row.dirty && !row.sending}
            problem={row.problem}
            problemId={problemId}
            savable
            saved={row.saved}
            saveRef={saveRef}
            sending={false}
            stale={row.stale}
            onCancel={row.cancel}
            onDismiss={onDismiss}
            onKeep={row.keepTheirs}
            onReview={row.reviewOwn}
          />
        }
        controlId={boxId}
        hint={t("instance.updateCheck.hint")}
        hintId={hintId}
        label={t("instance.key.updateCheck")}
        leftover={leftover}
      >
        <div className={styles["controls"]}>
          <Checkbox
            checked={row.draft}
            describedBy={describedBy}
            id={boxId}
            inputRef={boxRef}
            onChange={row.change}
          />
        </div>
      </SettingRow>
    </form>
  );
}
