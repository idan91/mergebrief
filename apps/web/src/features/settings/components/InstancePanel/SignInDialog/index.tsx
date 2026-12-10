import { SAVE_SIGN_IN_MAX_AGE_MS } from "contract";
import { useId, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonElements, ButtonVariants } from "@web/components/Button";
import { Modal } from "@web/components/Modal";
import { buildSignInHref } from "@web/data/sign-in";
import { renderedLocale } from "@web/i18n/locale";
import { MS_PER_MINUTE, SETBACK_COPY } from "../setting-save/consts";
import { SaveFlowKinds, type SignInFlow } from "../setting-save/types";
import { formatSignInAge } from "../setting-save/utils";
import styles from "./SignInDialog.module.scss";

export interface SignInDialogProps {
  /** Absent while no save waits on a sign-in; the dialog is then closed. */
  flow: SignInFlow | undefined;
  /** Opens the sign-in window. It runs inside the click, or the browser blocks the window. */
  onContinue: () => void;
  /** Drops the sign-in; the change stays unsaved in its field. */
  onCancel: () => void;
}

const SAVE_SIGN_IN_MAX_AGE_MINUTES = SAVE_SIGN_IN_MAX_AGE_MS / MS_PER_MINUTE;

/** Where a same-tab sign-in lands back: the page as its address names it. */
function readPageAddress(): string {
  return `${window.location.pathname}${window.location.search}`;
}

export interface SignInStepsProps {
  flow: SignInFlow;
  headingId: string;
  cancelRef: RefObject<HTMLButtonElement | null>;
  onContinue: () => void;
  onCancel: () => void;
}

/** The dialog's content for one step; the dialog keeps the last one through its exit. */
function SignInSteps({
  flow,
  headingId,
  cancelRef,
  onContinue,
  onCancel,
}: SignInStepsProps) {
  const { i18n, t } = useTranslation();
  const locale = renderedLocale(i18n.resolvedLanguage);
  const signedInAtMs = flow.madeBy?.signedInAtMs;
  const detail =
    signedInAtMs === undefined
      ? t("instance.signIn.detailNoAge", {
          minutes: SAVE_SIGN_IN_MAX_AGE_MINUTES,
        })
      : t("instance.signIn.detail", {
          minutes: SAVE_SIGN_IN_MAX_AGE_MINUTES,
          age: formatSignInAge(signedInAtMs, flow.askedAtMs, locale),
        });
  const waiting = flow.kind === SaveFlowKinds.WAITING;
  const blocked = flow.kind === SaveFlowKinds.BLOCKED;
  const setback = flow.kind === SaveFlowKinds.ASKING ? flow.setback : undefined;
  const continueLabel = waiting
    ? t("instance.signIn.waitingAction")
    : t("instance.signIn.continue");
  const sameTabHref = blocked ? buildSignInHref(readPageAddress()) : undefined;

  return (
    <>
      <Modal.Header
        close={onCancel}
        detail={detail}
        id={headingId}
        title={t("instance.signIn.title")}
      />
      <div className={styles["body"]}>
        <dl className={styles["change"]}>
          <dt className={styles["changeLabel"]}>
            {t("instance.signIn.change")}
          </dt>
          <dd className={styles["changeText"]}>{flow.change.summary}</dd>
        </dl>
        <p className={styles["hint"]}>{t("instance.signIn.hint")}</p>
        <p className={styles["status"]} role="status">
          {waiting ? t("instance.signIn.waiting") : undefined}
        </p>
        <div className={styles["problem"]} role="alert">
          {setback === undefined ? undefined : (
            <p>{t(SETBACK_COPY[setback])}</p>
          )}
          {blocked ? <p>{t("instance.signIn.blocked")}</p> : undefined}
        </div>
      </div>
      <Modal.Footer>
        <Button className={styles["action"]} ref={cancelRef} onClick={onCancel}>
          {t("instance.signIn.cancel")}
        </Button>
        {sameTabHref === undefined ? undefined : (
          <Button
            as={ButtonElements.ANCHOR}
            className={styles["action"]}
            href={sameTabHref}
          >
            {t("instance.signIn.sameTab")}
          </Button>
        )}
        <Button
          className={styles["action"]}
          disabled={waiting}
          loading={waiting}
          variant={ButtonVariants.PRIMARY}
          onClick={onContinue}
        >
          {continueLabel}
        </Button>
      </Modal.Footer>
    </>
  );
}

/**
 * Asks for a fresh GitHub sign-in before a save, with the change in words.
 * Focus lands on Cancel and returns to the control that asked. A setback
 * and a blocked window are read out as alerts, the wait as a status.
 */
export function SignInDialog({
  flow,
  onContinue,
  onCancel,
}: SignInDialogProps) {
  const headingId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      close={onCancel}
      initialFocus={cancelRef}
      labelledBy={headingId}
      open={flow !== undefined}
      opener={flow?.change.opener}
    >
      {flow === undefined ? undefined : (
        <SignInSteps
          cancelRef={cancelRef}
          flow={flow}
          headingId={headingId}
          onCancel={onCancel}
          onContinue={onContinue}
        />
      )}
    </Modal>
  );
}
