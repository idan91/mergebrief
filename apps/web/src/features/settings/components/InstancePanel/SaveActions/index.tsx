import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import styles from "./SaveActions.module.scss";

export interface SaveActionsProps {
  /** The row holds a draft: Cancel and Save show. */
  dirty: boolean;
  /** Save stays in view while clean, off until there is a draft. */
  holdsSave?: boolean | undefined;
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
      {dirty ? (
        <Button
          className={styles["action"]}
          disabled={sending}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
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
      <p aria-live="polite" className={styles["saved"]} role="status">
        {saved ? (
          <>
            <Icon name={IconNames.CHECK} size={IconSizes.SM} />
            {t("instance.valueSave.saved")}
          </>
        ) : undefined}
      </p>
    </div>
  );
}
