import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@web/components/Button";
import { IconNames } from "@web/components/Icon/types";
import { AllowedList } from "../AllowedList";
import { AddPlacements } from "../AllowedList/types";
import type { SettingSaver } from "../setting-save/types";
import { Candidates } from "./Candidates";
import { useAllowedAccountsFacade } from "./useAllowedAccountsFacade";
import styles from "./AllowedAccounts.module.scss";

export interface AllowedAccountsProps {
  /** Its sub-tab is the one shown; the list is read only then. */
  shown: boolean;
  /** The panel's one save, which asks for a sign-in when this one is too old. */
  saver: SettingSaver;
}

/** The organizations and personal accounts whose App installations let people sign in: the list, a Remove on each row, and the installed accounts to add from. */
export function AllowedAccounts({ shown, saver }: AllowedAccountsProps) {
  const { t } = useTranslation();
  const candidatesId = useId();
  const blockId = useId();
  const accounts = useAllowedAccountsFacade(shown, saver);
  const blockedBy = accounts.listBlock === undefined ? undefined : blockId;
  const toggleHeld = accounts.listBlock !== undefined || accounts.addOut;

  return (
    <AllowedList
      addPlacement={AddPlacements.BESIDE_HEADING}
      busy={accounts.busy}
      description={t("instance.accounts.description")}
      emptyText={t("instance.accounts.empty")}
      failed={accounts.failed}
      heading={t("instance.key.allowedAccounts")}
      icon={IconNames.USERS}
      loadingLabel={t("instance.accounts.loading")}
      removalProblem={accounts.removalProblem}
      retrying={accounts.retrying}
      rows={accounts.rows}
      savedLine={accounts.savedLine}
      onRegister={accounts.registerRemove}
      removalAsk={accounts.removalAsk}
      onConfirmRemoval={accounts.confirmRemoval}
      onKeepRemoval={accounts.keepRemoval}
      onRemove={accounts.askRemove}
      onRetry={accounts.retry}
    >
      {accounts.rows === undefined ? undefined : (
        <div className={styles["add"]}>
          <Button
            aria-controls={candidatesId}
            aria-describedby={blockedBy}
            aria-expanded={accounts.open}
            className={styles["open"]}
            disabled={toggleHeld}
            ref={accounts.addStart}
            onClick={accounts.toggleCandidates}
          >
            {t("instance.accounts.open")}
          </Button>
          {accounts.listBlock === undefined ? undefined : (
            <p className={styles["block"]} id={blockId}>
              {t(accounts.listBlock.key, accounts.listBlock.values)}
            </p>
          )}
          <div
            className={styles["candidates"]}
            hidden={!accounts.open}
            id={candidatesId}
          >
            {accounts.open ? (
              <Candidates
                addingId={accounts.addingId}
                addOut={accounts.addOut}
                block={accounts.listBlock}
                busy={accounts.busy}
                failed={accounts.candidatesFailed}
                offered={accounts.offered}
                problem={accounts.addProblem}
                retrying={accounts.candidatesRetrying}
                onAdd={accounts.add}
                onClose={accounts.closeCandidates}
                onRegister={accounts.registerAdd}
                onRetry={accounts.retryCandidates}
              />
            ) : undefined}
          </div>
        </div>
      )}
    </AllowedList>
  );
}
