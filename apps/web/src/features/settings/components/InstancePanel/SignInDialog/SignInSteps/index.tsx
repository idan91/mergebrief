import { SAVE_SIGN_IN_MAX_AGE_MS } from "contract";
import type { MouseEvent, RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonElements, ButtonVariants } from "@web/components/Button";
import { Modal } from "@web/components/Modal";
import { buildSignInHref } from "@web/data/sign-in";
import { allowPageLeave } from "@web/hooks/useUnsavedComposerGuard";
import { renderedLocale } from "@web/i18n/locale";
import { HeldChangeSummary } from "../../HeldChangeSummary";
import { PassphraseField } from "../../PassphraseField";
import { usePassphraseEntry } from "../../PassphraseField/usePassphraseEntry";
import { MS_PER_MINUTE, SETBACK_COPY } from "../../setting-save/consts";
import { SaveFlowKinds, type SignInFlow } from "../../setting-save/types";
import { formatSignInAge, isSignInTooOld } from "../../setting-save/utils";
import styles from "./SignInSteps.module.scss";

const SAVE_SIGN_IN_MAX_AGE_MINUTES = SAVE_SIGN_IN_MAX_AGE_MS / MS_PER_MINUTE;

/** The same-tab link leaves this tab on a plain click; a click that opens it elsewhere keeps the page and its guard. */
function leaveForSignIn(
  event: MouseEvent<HTMLAnchorElement>,
  guardIds: readonly string[],
): void {
  const elsewhere =
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey;
  if (!elsewhere) {
    allowPageLeave(guardIds);
  }
}

/** Where a same-tab sign-in lands back: the page as its address names it. */
function readPageAddress(): string {
  return `${window.location.pathname}${window.location.search}`;
}

export interface SignInStepsProps {
  flow: SignInFlow;
  headingId: string;
  cancelRef: RefObject<HTMLButtonElement | null>;
  fieldRef: RefObject<HTMLInputElement | null>;
  onContinue: (passphrase: string | undefined) => void;
  onCancel: () => void;
}

/** The dialog's content for one step; the dialog keeps the last one through its exit. */
export function SignInSteps({
  flow,
  headingId,
  cancelRef,
  fieldRef,
  onContinue,
  onCancel,
}: SignInStepsProps) {
  const { i18n, t } = useTranslation();
  const entry = usePassphraseEntry(fieldRef);
  const needsPassphrase = flow.change.needsPassphrase;
  const locale = renderedLocale(i18n.resolvedLanguage);
  const signedInAtMs = flow.madeBy?.signedInAtMs;
  // An age the browser's clock calls fresh, or puts ahead, would read as nonsense beside the server's refusal.
  const showsAge =
    signedInAtMs !== undefined && isSignInTooOld(signedInAtMs, flow.askedAtMs);
  const detail =
    signedInAtMs === undefined || !showsAge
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

  function continueSignIn(): void {
    if (!needsPassphrase) {
      onContinue(undefined);
      return;
    }
    const passphrase = entry.take();
    if (passphrase !== undefined) {
      onContinue(passphrase);
    }
  }

  return (
    <>
      <Modal.Header
        close={onCancel}
        detail={detail}
        id={headingId}
        title={t("instance.signIn.title")}
      />
      <div className={styles["body"]}>
        <HeldChangeSummary
          summary={flow.change.summary}
          readBack={flow.change.readBack}
        />
        {needsPassphrase ? (
          <PassphraseField
            problem={entry.problem}
            readOnly={waiting}
            ref={fieldRef}
            value={entry.passphrase}
            onEdit={entry.edit}
          />
        ) : undefined}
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
            onClick={(event) => {
              leaveForSignIn(event, flow.change.guardIds);
            }}
          >
            {t("instance.signIn.sameTab")}
          </Button>
        )}
        <Button
          className={styles["action"]}
          disabled={waiting}
          loading={waiting}
          variant={ButtonVariants.PRIMARY}
          onClick={continueSignIn}
        >
          {continueLabel}
        </Button>
      </Modal.Footer>
    </>
  );
}
