import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import {
  useConnectionFormFacade,
  type ConnectionFormOptions,
} from "./useConnectionFormFacade";
import styles from "./ConnectionForm.module.scss";

export interface ConnectionFormProps extends ConnectionFormOptions {
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** This form's write is on the wire. */
  sending: boolean;
}

/**
 * A model provider's key form under its row: the provider's refusal when it
 * refused the key, the key field, what makes a good key, and Remove, Cancel
 * and Save and check. Remove asks once more in place.
 */
export function ConnectionForm({
  view,
  busy,
  sending,
  onSave,
  onRemove,
  onClose,
}: ConnectionFormProps) {
  const { t } = useTranslation();
  const fieldId = useId();
  const fieldProblemId = useId();
  const adviceId = useId();
  const form = useConnectionFormFacade({ view, onSave, onRemove, onClose });
  const saveBlocked = form.emptySecret || busy;

  return (
    <form
      aria-label={view.actionName}
      className={styles["form"]}
      noValidate
      onSubmit={form.submit}
    >
      {view.refusal === undefined ? undefined : (
        <div className={styles["refusal"]}>
          <p className={styles["lead"]}>{view.refusal.lead}</p>
          {view.refusal.words === undefined ? undefined : (
            <p className={styles["words"]}>{view.refusal.words}</p>
          )}
        </div>
      )}
      <div className={styles["field"]}>
        <label className={styles["label"]} htmlFor={fieldId}>
          {form.keyLabel}
        </label>
        <input
          aria-describedby={`${fieldProblemId} ${adviceId}`}
          aria-invalid={form.fieldInvalid ? true : undefined}
          autoCapitalize="off"
          autoComplete="off"
          className={styles["input"]}
          id={fieldId}
          placeholder={t("instance.connections.form.placeholder")}
          ref={form.fieldRef}
          spellCheck={false}
          type="password"
          value={form.secret}
          onChange={(event) => {
            form.edit(event.target.value);
          }}
        />
        <p className={styles["fieldProblem"]} id={fieldProblemId} role="alert">
          {form.fieldProblemText}
        </p>
      </div>
      <p className={styles["advice"]} id={adviceId}>
        {form.advice}
      </p>
      {form.confirming ? (
        <div className={styles["confirm"]}>
          <div className={styles["question"]}>
            <p className={styles["ask"]}>
              {t("instance.connections.form.confirmRemove", {
                name: view.name,
              })}
            </p>
            {view.usedByGenerator ? (
              <p className={styles["warn"]}>
                {t("instance.connections.form.confirmGenerator")}
              </p>
            ) : undefined}
          </div>
          <div className={styles["buttons"]}>
            <Button
              ref={form.keepRef}
              size={ButtonSizes.SM}
              type="button"
              onClick={form.keep}
            >
              {t("instance.connections.form.keep")}
            </Button>
            <Button
              disabled={busy}
              loading={sending}
              size={ButtonSizes.SM}
              type="button"
              variant={ButtonVariants.DANGER}
              onClick={form.confirmRemove}
            >
              {t("instance.connections.form.confirm")}
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles["bar"]}>
          {view.removable ? (
            <Button
              className={styles["remove"]}
              disabled={busy}
              ref={form.removeRef}
              size={ButtonSizes.SM}
              type="button"
              variant={ButtonVariants.GHOST_DANGER}
              onClick={form.askRemove}
            >
              {t("instance.connections.form.remove")}
            </Button>
          ) : undefined}
          <div className={styles["buttons"]}>
            <Button
              size={ButtonSizes.SM}
              type="button"
              variant={ButtonVariants.GHOST}
              onClick={form.cancel}
            >
              {t("instance.connections.form.cancel")}
            </Button>
            <Button
              disabled={saveBlocked}
              loading={sending}
              ref={form.saveRef}
              size={ButtonSizes.SM}
              type="submit"
              variant={ButtonVariants.PRIMARY}
            >
              {t("instance.connections.form.save")}
            </Button>
          </div>
        </div>
      )}
      <p className={styles["formProblem"]} role="alert">
        {form.formProblemText}
      </p>
    </form>
  );
}
