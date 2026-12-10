import type { AllowedAccountCandidateView } from "contract";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import styles from "./AccountCandidate.module.scss";

export interface AccountCandidateProps {
  candidate: AllowedAccountCandidateView;
  adding: boolean;
  /** The panel's save is busy, or the list cannot take another entry. */
  held: boolean;
  /** The Add button is the control focus returns to. */
  onAdd: (candidate: AllowedAccountCandidateView, opener: HTMLElement) => void;
  /** Hands the block this candidate's Add, so an add can land focus on the next one. */
  onRegister: (githubId: string, button: HTMLButtonElement | null) => void;
}

/**
 * One account the App is installed on, by the login GitHub answers now, with
 * its own Add. Plain text on two lines, as a list row: a long login cuts off
 * with an ellipsis, and the Add button's name carries it whole.
 */
export function AccountCandidate({
  candidate,
  adding,
  held,
  onAdd,
  onRegister,
}: AccountCandidateProps) {
  const { t } = useTranslation();
  const addLabel = adding
    ? t("instance.accounts.adding")
    : t("instance.accounts.add");

  return (
    <li className={styles["row"]}>
      <div className={styles["text"]}>
        <span className={styles["name"]}>{candidate.login}</span>
        <span className={styles["detail"]}>
          {t("instance.accounts.entryId", { id: candidate.githubId })}
        </span>
      </div>
      <Button
        aria-label={t("instance.accounts.addLabel", { login: candidate.login })}
        className={styles["add"]}
        disabled={held}
        loading={adding}
        ref={(button) => {
          onRegister(candidate.githubId, button);
        }}
        size={ButtonSizes.SM}
        onClick={(event) => {
          onAdd(candidate, event.currentTarget);
        }}
      >
        {addLabel}
      </Button>
    </li>
  );
}
