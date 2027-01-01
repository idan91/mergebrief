import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { InboxArchivedFilters, type InboxArchivedFilter } from "types/inbox";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Checkbox } from "@web/components/Checkbox";
import { Icon } from "@web/components/Icon";
import { IconNames } from "@web/components/Icon/types";
import { LinkButton } from "@web/components/LinkButton";
import { LiveReadStates, type LiveReadState } from "../../../types";
import styles from "./SelectionHeader.module.scss";

export interface SelectionHeaderProps {
  /** Rows on this page. */
  pageCount: number;
  /** Rows matching the filters across every page. */
  total: number;
  /** The most rows a matching-wide action takes. */
  cap: number;
  selectedCount: number;
  /** Ticked rows the viewer may delete. */
  deletableCount: number;
  allSelected: boolean;
  someSelected: boolean;
  /** The reviewer chose every matching row, beyond this page. */
  allMatching: boolean;
  /** Anything but done stands where the total would: a list not checked with GitHub has none to state. */
  liveRead?: LiveReadState;
  /** The view: Archive in the Inbox, Unarchive in the archived view. */
  archived: InboxArchivedFilter;
  /** A bulk action is running: every action holds. */
  busy: boolean;
  /** Rows are being picked, so the bar offers Clear. */
  selecting: boolean;
  /** The Select button that opened the bar has just hidden: the page checkbox takes the focus. */
  takeFocus?: boolean;
  onSelectPage: (checked: boolean) => void;
  onSelectAllMatching: () => void;
  onClearAllMatching: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onClear: () => void;
  onStartSelecting: () => void;
}

/**
 * The row over the list, on the rows' own grid: the page checkbox over the
 * rows' lead slot, the total or the selected count where the row titles
 * start, the way to every matching row once the page is ticked, and the bulk
 * actions at the end.
 */
export function SelectionHeader({
  pageCount,
  total,
  cap,
  selectedCount,
  deletableCount,
  allSelected,
  someSelected,
  allMatching,
  liveRead = LiveReadStates.DONE,
  archived,
  busy,
  selecting,
  takeFocus = false,
  onSelectPage,
  onSelectAllMatching,
  onClearAllMatching,
  onArchive,
  onDelete,
  onClear,
  onStartSelecting,
}: SelectionHeaderProps) {
  const { t } = useTranslation();
  const matchingRef = useRef<HTMLButtonElement>(null);
  const onlyPageRef = useRef<HTMLButtonElement>(null);
  const pageRef = useRef<HTMLInputElement>(null);
  const focusSwap = useRef(false);
  // Either link unmounts under the pointer or the keyboard as it swaps for
  // the other; the replacement takes the focus, the page checkbox failing that.
  useEffect(() => {
    if (!focusSwap.current) {
      return;
    }
    focusSwap.current = false;
    const replacement = allMatching ? onlyPageRef.current : matchingRef.current;
    (replacement ?? pageRef.current)?.focus();
  }, [allMatching]);
  useEffect(() => {
    if (takeFocus) {
      pageRef.current?.focus();
    }
  }, [takeFocus]);
  function handleSelectAllMatching(): void {
    focusSwap.current = true;
    onSelectAllMatching();
  }
  function handleClearAllMatching(): void {
    focusSwap.current = true;
    onClearAllMatching();
  }
  const capped = cap < total;
  const matched = Math.min(total, cap);
  const beyondPage = total > pageCount;
  const undeletable = selectedCount - deletableCount;
  const hasSelection = selectedCount > 0;
  const actionCount = allMatching ? matched : selectedCount;

  let middle: ReactNode;
  if (allMatching) {
    middle = (
      <>
        <strong>
          {capped
            ? t("home.inbox.select.firstMatching", { cap, count: total })
            : t("home.inbox.select.allMatching", { count: total })}
        </strong>
        <span aria-hidden="true"> · </span>
        <LinkButton
          disabled={busy}
          ref={onlyPageRef}
          onClick={handleClearAllMatching}
        >
          {t("home.inbox.select.onlyPage")}
        </LinkButton>
      </>
    );
  } else if (!selecting) {
    let totalText: string = beyondPage
      ? t("home.inbox.select.showing", { page: pageCount, count: total })
      : t("home.inbox.select.total", { count: total });
    if (liveRead === LiveReadStates.CHECKING) {
      totalText = t("home.inbox.liveRead.checking");
    } else if (liveRead === LiveReadStates.MISSED) {
      totalText = t("home.inbox.liveRead.missed");
    }
    middle = (
      <span className={styles["total"]} data-live-read={liveRead}>
        {totalText}
      </span>
    );
  } else if (!hasSelection) {
    middle = <span>{t("home.inbox.select.none")}</span>;
  } else {
    middle = (
      <>
        <strong>
          {t("home.inbox.select.count", { count: selectedCount })}
        </strong>
        {undeletable > 0 ? (
          <>
            <span aria-hidden="true"> · </span>
            {t("home.inbox.select.undeletable", { count: undeletable })}
          </>
        ) : null}
        {allSelected && beyondPage ? (
          <>
            <span aria-hidden="true"> · </span>
            <LinkButton
              disabled={busy}
              ref={matchingRef}
              onClick={handleSelectAllMatching}
            >
              {capped
                ? t("home.inbox.select.matchingCapped", { cap, count: total })
                : t("home.inbox.select.matching", { count: total })}
            </LinkButton>
          </>
        ) : null}
      </>
    );
  }

  const archiveCount =
    archived === InboxArchivedFilters.ONLY
      ? t("home.inbox.select.unarchive", { count: actionCount })
      : t("home.inbox.select.archive", { count: actionCount });
  const deleteCount = allMatching
    ? t("home.inbox.select.deleteMatching")
    : t("home.inbox.select.delete", { count: deletableCount });
  const archiveAction =
    archived === InboxArchivedFilters.ONLY
      ? t("home.inbox.actions.unarchive")
      : t("home.inbox.actions.archive");
  const archiveLabel = hasSelection ? archiveCount : archiveAction;
  const deleteLabel = hasSelection
    ? deleteCount
    : t("home.inbox.actions.delete");
  const archiveHeld = busy || !hasSelection;
  const deleteHeld = busy || (!allMatching && deletableCount === 0);

  return (
    <div
      className={styles["header"]}
      data-selecting={selecting}
      data-paged={beyondPage || undefined}
      data-testid="selection-header"
    >
      <span className={styles["lead"]}>
        <Checkbox
          ariaLabel={t("home.inbox.select.page")}
          checked={allSelected || allMatching}
          className={styles["checkbox"]}
          disabled={busy}
          indeterminate={someSelected}
          inputRef={pageRef}
          onChange={onSelectPage}
        />
      </span>
      <p className={styles["middle"]}>{middle}</p>
      <div className={styles["actions"]}>
        {selecting ? (
          <Button
            aria-label={t("home.inbox.select.clear")}
            className={styles["clear"]}
            disabled={busy}
            size={ButtonSizes.SM}
            variant={ButtonVariants.GHOST}
            onClick={onClear}
          >
            <Icon name={IconNames.X} />
            <span>{t("home.inbox.select.clear")}</span>
          </Button>
        ) : (
          <span className={styles["selectStart"]}>
            <Button
              size={ButtonSizes.SM}
              variant={ButtonVariants.GHOST}
              onClick={onStartSelecting}
            >
              {t("home.inbox.select.start")}
            </Button>
          </span>
        )}
        <Button
          className={styles["archive"]}
          disabled={archiveHeld}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST}
          onClick={onArchive}
        >
          {archiveLabel}
        </Button>
        <Button
          className={styles["delete"]}
          disabled={deleteHeld}
          size={ButtonSizes.SM}
          variant={ButtonVariants.GHOST_DANGER}
          onClick={onDelete}
        >
          {deleteLabel}
        </Button>
      </div>
    </div>
  );
}
