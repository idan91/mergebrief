import { useId, type Ref } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import type { ListNotice } from "../../allowed-lists/types";
import styles from "./RetentionConfirm.module.scss";

export interface RetentionConfirmProps {
  /** The chosen window in words, which the Operator types back. */
  phrase: string;
  /** What the next nightly purge erases under the chosen window. */
  erases: string;
  typed: string;
  confirmed: boolean;
  busy: boolean;
  sending: boolean;
  /** Why the last save was refused. */
  problem: ListNotice | undefined;
  confirmRef: Ref<HTMLButtonElement>;
  onType: (text: string) => void;
  onCancel: () => void;
}

/**
 * The step a shorter retention window takes before its save: what the next
 * nightly purge erases, that the save itself erases nothing, and a field
 * the Operator types the window into. The confirm button submits the row's
 * form, and stays off until the typed text is the window.
 */
export function RetentionConfirm({
  phrase,
  erases,
  typed,
  confirmed,
  busy,
  sending,
  problem,
  confirmRef,
  onType,
  onCancel,
}: RetentionConfirmProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const bodyId = useId();
  const fieldId = useId();

  return (
    <div
      aria-describedby={bodyId}
      aria-labelledby={headingId}
      className={styles["confirm"]}
      role="group"
    >
      <p className={styles["heading"]} id={headingId}>
        {t("instance.retention.confirm.heading", { window: phrase })}
      </p>
      <div className={styles["body"]} id={bodyId}>
        <p className={styles["line"]}>{erases}</p>
        <p className={styles["line"]}>
          {t("instance.retention.confirm.whenErased")}
        </p>
      </div>
      <label className={styles["prompt"]} htmlFor={fieldId}>
        <Trans
          components={[<strong key="phrase" className={styles["phrase"]} />]}
          i18nKey="instance.retention.confirm.prompt"
          values={{ phrase }}
        />
      </label>
      <div className={styles["actions"]}>
        <input
          autoComplete="off"
          className={styles["field"]}
          id={fieldId}
          spellCheck={false}
          type="text"
          value={typed}
          onChange={(event) => {
            onType(event.target.value);
          }}
        />
        <Button
          disabled={busy}
          size={ButtonSizes.SM}
          type="button"
          variant={ButtonVariants.SECONDARY}
          onClick={onCancel}
        >
          {t("instance.valueSave.cancel")}
        </Button>
        <Button
          disabled={!confirmed || busy}
          loading={sending}
          ref={confirmRef}
          size={ButtonSizes.SM}
          type="submit"
          variant={ButtonVariants.DANGER}
        >
          {sending
            ? t("instance.valueSave.saving")
            : t("instance.retention.confirm.action", { window: phrase })}
        </Button>
      </div>
      {problem === undefined ? undefined : (
        <p className={styles["problem"]} role="alert">
          {t(problem.key, problem.values)}
        </p>
      )}
    </div>
  );
}
