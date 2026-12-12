import type { AttachmentLimitsForm } from "contract";
import { useId, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";

import { NumberField, NumberKeypads } from "../NumberField";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { ATTACHMENT_LIMIT_FIELDS } from "./consts";
import { useAttachmentLimitsEditorFacade } from "./useAttachmentLimitsEditorFacade";
import { readFieldMinimum } from "./utils";
import styles from "./AttachmentLimitsEditor.module.scss";

export interface AttachmentLimitsEditorProps {
  /** The four limits as the config read holds them, with the read's revision. */
  saved: ValueReading<AttachmentLimitsForm>;
  /** The config file's dotted keys still set for the limits, which are no longer read. */
  leftovers: readonly string[];
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

/**
 * The attachment limits as one form: files and megabytes per reviewer per
 * window, the window's length, and the largest media file shown, under one
 * Save that stays in view and is off while nothing changed. Enter in a
 * field saves.
 */
export function AttachmentLimitsEditor({
  saved,
  leftovers,
  saver,
  refreshConfig,
}: AttachmentLimitsEditorProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const noteId = useId();
  const idPrefix = useId();
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useAttachmentLimitsEditorFacade({
    saved,
    saver,
    refreshConfig,
    firstFieldRef,
    saveRef,
  });

  return (
    <section aria-labelledby={headingId} className={styles["group"]}>
      <h2 className={styles["heading"]} id={headingId}>
        {t("instance.groups.attachments")}
      </h2>
      <form
        noValidate
        className={styles["card"]}
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        <div className={styles["fields"]}>
          {ATTACHMENT_LIMIT_FIELDS.map((spec, index) => {
            const fieldId = `${idPrefix}-${spec.field}`;
            const problem = form.badFields.has(spec.field)
              ? t("instance.attachments.invalid", {
                  minimum: readFieldMinimum(spec.field),
                })
              : undefined;
            return (
              <div key={spec.field} className={styles["field"]}>
                <label className={styles["label"]} htmlFor={fieldId}>
                  {t(spec.labelKey)}
                </label>
                <NumberField
                  hintId={noteId}
                  id={fieldId}
                  keypad={NumberKeypads.WHOLE}
                  problem={problem}
                  ref={index === 0 ? firstFieldRef : null}
                  unit={t(spec.unitKey)}
                  value={form.draft[spec.field]}
                  onEdit={(text) => {
                    form.editField(spec.field, text);
                  }}
                />
              </div>
            );
          })}
        </div>
        <p className={styles["note"]} id={noteId}>
          {t("instance.attachments.note")}
        </p>
        {leftovers.map((line) => (
          <p key={line} className={styles["leftover"]}>
            <Trans
              components={[
                <code key="line" className={styles["line"]}>
                  {line}
                </code>,
              ]}
              i18nKey="instance.leftover"
            />
          </p>
        ))}
        <SaveOutcome
          busy={saver.busy}
          dirty={form.dirty}
          holdsSave
          problem={form.problem}
          savable={!form.invalid}
          saved={form.saved}
          saveRef={saveRef}
          sending={form.sending}
          stale={form.stale}
          onCancel={form.cancel}
          onKeep={form.keepTheirs}
          onReview={form.reviewOwn}
        />
      </form>
    </section>
  );
}
