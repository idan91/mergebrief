import type { TranslationKey } from "i18n";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { RequestBounds } from "contract";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { usePopoverContext } from "@web/components/Popover/context";
import styles from "./SavedNote.module.scss";

export interface SavedNoteProps {
  note: string;
  setNote: (note: string) => void;
  saved: boolean;
  pending: boolean;
  /** The item's removal is out; its note takes no words until it settles. */
  removing: boolean;
  failed: TranslationKey | undefined;
  readOnly: boolean;
  submit: () => Promise<boolean>;
  remove: () => Promise<boolean>;
}

/** The saved change's panel: what happened, a note for later, and the way to undo it. */
export function SavedNote({
  note,
  setNote,
  saved,
  pending,
  removing,
  failed,
  readOnly,
  submit,
  remove,
}: SavedNoteProps) {
  const { t } = useTranslation();
  const { close } = usePopoverContext();
  const failedId = useId();
  const [removeFailed, setRemoveFailed] = useState(false);
  const unsaved = pending
    ? t("review.saved.saving")
    : t("review.saved.unsaved");
  const heading = saved ? t("review.saved.title") : unsaved;
  // This button only saves, so a failed removal must not promise a retry here.
  const retries = failed !== undefined && !removeFailed;
  const submitLabel = retries
    ? t("review.saved.retry")
    : t("review.saved.done");

  async function submitNote() {
    setRemoveFailed(false);
    if (await submit()) {
      close();
    }
  }

  async function removeItem() {
    const removed = await remove();
    setRemoveFailed(!removed);
    if (removed) {
      close();
    }
  }

  function finish(event: FormEvent) {
    event.preventDefault();
    if (readOnly) {
      close();
      return;
    }
    void submitNote();
  }

  return (
    <form className={styles["body"]} onSubmit={finish}>
      <p className={styles["heading"]}>{heading}</p>
      <label className={styles["field"]}>
        <span>{t("review.saved.note")}</span>
        <input
          aria-describedby={failed ? failedId : undefined}
          autoComplete="off"
          maxLength={RequestBounds.SAVED_ITEM_WORDING}
          readOnly={readOnly || removing}
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {failed ? (
        <p className={styles["failed"]} id={failedId} role="alert">
          {t(failed)}
        </p>
      ) : null}
      <div className={styles["actions"]}>
        {saved && !readOnly ? (
          <Button
            disabled={pending}
            size={ButtonSizes.SM}
            variant={ButtonVariants.GHOST}
            onClick={() => void removeItem()}
          >
            {t("review.saved.remove")}
          </Button>
        ) : null}
        <Button className={styles["done"]} size={ButtonSizes.SM} type="submit">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
