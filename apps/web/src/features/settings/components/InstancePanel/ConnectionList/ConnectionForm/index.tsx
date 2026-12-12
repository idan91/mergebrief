import { useId } from "react";
import { useTranslation } from "react-i18next";
import { JiraSiteRules } from "types";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { ConnectionField } from "./ConnectionField";
import { ConnectionFieldInputs } from "./ConnectionField/types";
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
  /** The form sits in a tracker service's region, boxed as its tracker forms are; elsewhere it is a band across the card. */
  boxed: boolean;
}

/**
 * A service's secret form under its row: the service's refusal when it
 * refused the secret, Jira's site and account email, the secret field, what
 * makes a good secret, and Remove, Cancel and Save and check. Remove asks
 * once more in place. While its write is out, Cancel and the row's own
 * action are off, so a refusal lands in a form that is still open.
 */
export function ConnectionForm({
  view,
  busy,
  sending,
  boxed,
  onSave,
  onRemove,
  onClose,
}: ConnectionFormProps) {
  const { t } = useTranslation();
  const adviceId = useId();
  const form = useConnectionFormFacade({ view, onSave, onRemove, onClose });
  const saveBlocked = form.emptySecret || busy;
  const variant = boxed ? "boxed" : undefined;

  return (
    <form
      aria-label={view.actionName}
      className={styles["form"]}
      data-variant={variant}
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
      {form.isJira ? (
        <>
          <ConnectionField
            hint={t("instance.connections.jira.siteHint")}
            inputRef={form.siteRef}
            label={t("instance.connections.jira.siteLabel")}
            problem={form.siteProblem}
            suffix={`.${JiraSiteRules.CLOUD_DOMAIN}`}
            type={ConnectionFieldInputs.TEXT}
            value={form.site}
            onChange={form.editSite}
          />
          <ConnectionField
            hint={t("instance.connections.jira.emailHint")}
            inputRef={form.emailRef}
            label={t("instance.connections.jira.emailLabel")}
            problem={form.emailProblem}
            type={ConnectionFieldInputs.EMAIL}
            value={form.email}
            onChange={form.editEmail}
          />
        </>
      ) : undefined}
      <ConnectionField
        describedBy={adviceId}
        inputRef={form.secretRef}
        label={form.secretLabel}
        placeholder={form.placeholder}
        problem={form.secretProblem}
        type={ConnectionFieldInputs.PASSWORD}
        value={form.secret}
        onChange={form.editSecret}
      />
      <p className={styles["advice"]} id={adviceId}>
        {form.advice}
      </p>
      {form.confirming ? (
        <div className={styles["confirm"]}>
          <div className={styles["question"]}>
            <p className={styles["ask"]}>{form.confirmQuestion}</p>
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
              disabled={sending}
              size={ButtonSizes.SM}
              type="button"
              variant={ButtonVariants.SECONDARY}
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
