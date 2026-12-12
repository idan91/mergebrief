import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import styles from "./SaveActions.module.scss";

/** A line at the start of the bar, such as what a card's fields share. */
export interface SaveNote {
  readonly text: ReactNode;
  /** For a control that names the line in its description. */
  readonly id?: string | undefined;
  /** The line arrives later and is read out, so it stays mounted while empty. */
  readonly live?: boolean | undefined;
}

export interface SaveActionsProps {
  /** The row holds a draft: Cancel and Save show. */
  dirty: boolean;
  /** Save stays in view while clean, off until there is a draft. */
  holdsSave?: boolean | undefined;
  /** Cancel stays in view while clean, for a form that Cancel closes. */
  holdsCancel?: boolean | undefined;
  note?: SaveNote | undefined;
  /** The draft can be saved; a draft that breaks its rule cannot. */
  savable: boolean;
  /** This row's save is on the wire. */
  sending: boolean;
  /** The panel's one save is busy with another change. */
  busy: boolean;
  /** The last save landed and nothing was typed since. */
  saved: boolean;
  /** The Save button, where focus returns when a dialog the save opened closes. */
  saveRef: Ref<HTMLButtonElement>;
  onCancel: () => void;
}

/**
 * A row's save: Cancel and Save while it holds a draft, and a Saved line
 * after one lands. A save on the wire cannot be called back, so Cancel is
 * off until it answers. Save submits the row's form. The line is a status region
 * that stays mounted while empty, so its arrival is read out.
 */
export function SaveActions({
  dirty,
  holdsSave = false,
  holdsCancel = false,
  note,
  savable,
  sending,
  busy,
  saved,
  saveRef,
  onCancel,
}: SaveActionsProps) {
  const { t } = useTranslation();
  const saveLabel = sending
    ? t("instance.valueSave.saving")
    : t("instance.valueSave.save");
  const saveOff = !dirty || !savable || busy;

  return (
    <div className={styles["bar"]}>
      {note === undefined ? undefined : (
        <p
          className={styles["note"]}
          id={note.id}
          role={note.live === true ? "status" : undefined}
        >
          {note.text}
        </p>
      )}
      <p aria-live="polite" className={styles["saved"]} role="status">
        {saved ? (
          <>
            <Icon name={IconNames.CHECK} size={IconSizes.SM} />
            {t("instance.valueSave.saved")}
          </>
        ) : undefined}
      </p>
      {dirty || holdsCancel ? (
        <Button
          className={styles["action"]}
          disabled={sending}
          size={ButtonSizes.SM}
          variant={ButtonVariants.SECONDARY}
          onClick={onCancel}
        >
          {t("instance.valueSave.cancel")}
        </Button>
      ) : undefined}
      {dirty || holdsSave ? (
        <Button
          className={styles["action"]}
          disabled={saveOff}
          loading={sending}
          ref={saveRef}
          size={ButtonSizes.SM}
          type="submit"
          variant={ButtonVariants.PRIMARY}
        >
          {saveLabel}
        </Button>
      ) : undefined}
    </div>
  );
}
