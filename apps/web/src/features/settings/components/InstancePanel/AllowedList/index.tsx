import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import type { IconName } from "@web/components/Icon/types";
import { Skeleton } from "@web/components/Skeleton";
import type { EntryRow, ListNotice } from "../allowed-lists/types";
import { RemovalDialog } from "../RemovalDialog";
import type { RemovalAsk } from "../RemovalDialog/types";
import { AllowedEntry } from "./AllowedEntry";
import { LOADING_ROWS } from "./consts";
import type { AddPlacement } from "./types";
import styles from "./AllowedList.module.scss";

export interface AllowedListProps {
  heading: string;
  icon: IconName;
  /** What the list does, under the heading. */
  description?: string | undefined;
  /** Said while the list is read. */
  loadingLabel: string;
  emptyText: string;
  /** Absent until the list is read. */
  rows: readonly EntryRow[] | undefined;
  failed: boolean;
  retrying: boolean;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** What the last save did; the line stays mounted so a change to it is heard. */
  savedLine: string;
  /** Why the last change was not saved. */
  problem: ListNotice | undefined;
  onRetry: () => void;
  /** Asks for an entry's removal; the confirmation sends it. */
  onRemove: (entryId: string, opener: HTMLElement) => void;
  /** The removal waiting on its confirmation. */
  removalAsk: RemovalAsk | undefined;
  onKeepRemoval: () => void;
  onConfirmRemoval: () => void;
  onRegister: (entryId: string, button: HTMLButtonElement | null) => void;
  /** Where the block's own add sits against the list. */
  addPlacement: AddPlacement;
  /** The block's own add, after the list. */
  children: ReactNode;
}

/** One `allowed` list as a section: its heading, its rows with a Remove each, and what the last save did. */
export function AllowedList({
  heading,
  icon,
  description,
  loadingLabel,
  emptyText,
  rows,
  failed,
  retrying,
  busy,
  savedLine,
  problem,
  onRetry,
  onRemove,
  removalAsk,
  onKeepRemoval,
  onConfirmRemoval,
  onRegister,
  addPlacement,
  children,
}: AllowedListProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const listEmpty = rows?.length === 0;
  const loading = rows === undefined && !failed;

  return (
    <section
      aria-labelledby={headingId}
      className={styles["root"]}
      data-add={addPlacement}
    >
      <h2 className={styles["heading"]} id={headingId}>
        <Icon name={icon} />
        {heading}
      </h2>
      {description === undefined ? undefined : (
        <p className={styles["note"]}>{description}</p>
      )}
      <div className={styles["listing"]}>
        {loading ? (
          <Skeleton className={styles["list"]} label={loadingLabel}>
            {LOADING_ROWS.map((row) => (
              <div key={row} className={styles["shape"]}>
                <Skeleton.Rectangle width="9rem" />
                <Skeleton.Rectangle width="12rem" />
              </div>
            ))}
          </Skeleton>
        ) : undefined}
        {failed ? (
          <div className={styles["failed"]} role="alert">
            <p className={styles["failedText"]}>
              {t("instance.allowed.loadFailed")}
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
        {listEmpty ? <p className={styles["empty"]}>{emptyText}</p> : undefined}
        {rows !== undefined && !listEmpty ? (
          <ul className={styles["list"]}>
            {rows.map((row) => (
              <AllowedEntry
                key={row.id}
                busy={busy}
                row={row}
                onRegister={onRegister}
                onRemove={onRemove}
              />
            ))}
          </ul>
        ) : undefined}
        <p aria-live="polite" className={styles["saved"]} role="status">
          {savedLine}
        </p>
      </div>
      {problem === undefined ? undefined : (
        <p className={styles["problem"]} role="alert">
          {t(problem.key, problem.values)}
        </p>
      )}
      {children}
      <RemovalDialog
        ask={removalAsk}
        onConfirm={onConfirmRemoval}
        onKeep={onKeepRemoval}
      />
    </section>
  );
}
