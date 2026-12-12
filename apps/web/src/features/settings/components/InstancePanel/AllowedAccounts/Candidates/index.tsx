import type { AllowedAccountCandidateView } from "contract";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Skeleton } from "@web/components/Skeleton";
import type { ListNotice } from "../../allowed-lists/types";
import { AccountCandidate } from "./AccountCandidate";
import { LOADING_CANDIDATES } from "./consts";
import styles from "./Candidates.module.scss";

export interface CandidatesProps {
  /** Absent until GitHub answers. */
  offered: readonly AllowedAccountCandidateView[] | undefined;
  failed: boolean;
  retrying: boolean;
  /** The GitHub id whose add is on the wire. */
  addingId: string | undefined;
  /** An add is on the wire; Close waits for its outcome, which shows here. */
  addOut: boolean;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** Why no candidate can be added, such as a full list. */
  block: ListNotice | undefined;
  /** Why the last add was not saved. */
  problem: ListNotice | undefined;
  onRetry: () => void;
  onClose: () => void;
  onAdd: (candidate: AllowedAccountCandidateView, opener: HTMLElement) => void;
  onRegister: (githubId: string, button: HTMLButtonElement | null) => void;
}

/**
 * The accounts the App is installed on that the list does not hold, each
 * with its own Add. The none-left line sits in a status region that mounts
 * empty with the panel, so the answer is heard when it lands.
 */
export function Candidates({
  offered,
  failed,
  retrying,
  addingId,
  addOut,
  busy,
  block,
  problem,
  onRetry,
  onClose,
  onAdd,
  onRegister,
}: CandidatesProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const loading = offered === undefined && !failed;
  const noneLeft = offered?.length === 0;
  const someLeft = offered !== undefined && !noneLeft;
  const noneLine = noneLeft ? t("instance.accounts.noCandidates") : "";
  const held = busy || block !== undefined;
  const reason = problem ?? block;

  return (
    <div className={styles["panel"]}>
      <div className={styles["head"]}>
        <h3 className={styles["heading"]} id={headingId}>
          {t("instance.accounts.candidatesLabel")}
        </h3>
        <Button
          className={styles["close"]}
          disabled={addOut}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          onClick={onClose}
        >
          {t("instance.accounts.close")}
        </Button>
      </div>
      {loading ? (
        <Skeleton
          className={styles["list"]}
          label={t("instance.accounts.candidatesLoading")}
        >
          {LOADING_CANDIDATES.map((row) => (
            <div key={row} className={styles["shape"]}>
              <Skeleton.Rectangle width="8rem" />
              <Skeleton.Rectangle width="10rem" />
            </div>
          ))}
        </Skeleton>
      ) : undefined}
      {failed ? (
        <div className={styles["failed"]} role="alert">
          <p className={styles["failedText"]}>
            {t("instance.accounts.candidatesFailed")}
          </p>
          <Button
            className={styles["retry"]}
            loading={retrying}
            size={ButtonSizes.SM}
            onClick={onRetry}
          >
            {t("instance.retry")}
          </Button>
        </div>
      ) : undefined}
      {someLeft ? (
        <ul aria-labelledby={headingId} className={styles["list"]}>
          {offered.map((candidate) => (
            <AccountCandidate
              key={candidate.githubId}
              adding={candidate.githubId === addingId}
              candidate={candidate}
              held={held}
              onAdd={onAdd}
              onRegister={onRegister}
            />
          ))}
        </ul>
      ) : undefined}
      {reason === undefined ? undefined : (
        <p className={styles["problem"]} role="alert">
          {t(reason.key, reason.values)}
        </p>
      )}
      <p aria-live="polite" className={styles["none"]} role="status">
        {noneLine}
      </p>
    </div>
  );
}
