import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
} from "react";
import { Button, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconRotations } from "@web/components/Icon/types";
import { Toast } from "@web/components/Toast";
import type { ToastAction } from "@web/components/Toast/types";
import { useToast } from "@web/components/Toast/useToast";
import { useLatestRef } from "@web/hooks/useLatestRef";
import { useTranslation } from "react-i18next";
import {
  InboxArchivedFilters,
  type InboxArchivedFilter,
  type InboxSort,
  InboxLayouts,
  type InboxLayout,
} from "types/inbox";

import { FIRST_LOAD_SETTLE_MS, MATCHING_CAP } from "../../consts";
import type { InboxListSnapshot } from "../../queries";
import {
  LiveReadStates,
  type InboxItem,
  type InboxQueryParams,
  type LiveReadState,
} from "../../types";
import { readRowKey, splitAtFold } from "../../utils";
import { DeleteModal } from "./DeleteModal";
import styles from "./InboxList.module.scss";
import { InboxRow } from "./InboxRow";
import { formatRowAge } from "./InboxRow/utils";
import { LiveReadStatus } from "./LiveReadStatus";
import { PurgeAttachmentsModal } from "./PurgeAttachmentsModal";
import { SelectionHeader } from "./SelectionHeader";
import { ArchiveScopes, type ArchiveScope } from "./types";
import { useGoneRows } from "./useGoneRows";
import { useInboxArchive } from "./useInboxArchive";
import { useInboxCursor } from "./useInboxCursor";
import { useInboxDelete } from "./useInboxDelete";
import { useInboxPurge } from "./useInboxPurge";
import { useInboxSelection } from "./useInboxSelection";
import { useKeepCursorFocus } from "./useKeepCursorFocus";
import { useSteadyRows } from "./useSteadyRows";
import { focusCursorRow, listMatchingRows, readSelectionText } from "./utils";

const NO_PARAMS: InboxQueryParams = {};

type InboxListsStyle = CSSProperties & {
  "--rows": number;
};

export interface InboxListProps {
  items: readonly InboxItem[];
  sort: InboxSort;
  /** Folded splits the rows at the fold; mixed keeps them in the sort's order. */
  layout: InboxLayout;
  /** The Inbox, or the viewer's archived rows. */
  archived?: InboxArchivedFilter;
  /** The list's query, for reading every matching row beyond this page. */
  params?: InboxQueryParams;
  /** Rows matching the filters across every page. */
  total?: number;
  pageSize?: number;
  /** Names the page the rows answer; a change clears the selection. */
  pageKey?: string;
  /** The rows came ahead of a live read, whose answer must not move them under the reviewer. */
  liveReadDue?: boolean;
  liveRead?: LiveReadState;
  /** Epoch ms the rows were read. */
  readAt?: number;
  /** The rows took a failed read's place. Read as the list mounts: such rows show at once. */
  recovered?: boolean;
  /** The filters and the sort, on the heading's line. */
  controls?: ReactNode;
  /** What stands where the rows would, when there are none to show. */
  children?: ReactNode;
}

/**
 * The list under its heading. Folded, it splits at the fold: rows that
 * need the reviewer, a quiet line, then the rest, each side in the server
 * order; mixed, it is one list in that order.
 * When the document loads on the Inbox, every row fades up in a short
 * cascade; the arming attribute leaves once the last row has landed, and a
 * move inside the app never arms it. The keyboard cursor counts rows
 * straight through both sides, and the Toast on the heading's line says
 * what a row action did, with Undo after an archive.
 */
export function InboxList({
  items,
  sort,
  layout,
  archived = InboxArchivedFilters.HIDE,
  pageKey = "",
  params = NO_PARAMS,
  total = 0,
  pageSize = 1,
  liveReadDue = false,
  liveRead = LiveReadStates.DONE,
  readAt = 0,
  recovered = false,
  controls,
  children,
}: InboxListProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { history } = useRouter();
  const queryClient = useQueryClient();
  const firstLoad = useFirstLoad(recovered);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cursorRowRef = useRef<HTMLLIElement>(null);
  const listsRef = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const sides =
    layout === InboxLayouts.FOLDED
      ? splitAtFold(items)
      : { above: items, below: [] };
  const steady = useSteadyRows(
    { sides, pageKey, liveReadDue, readAt },
    listsRef,
  );
  const { above, below, release } = steady;
  const doneButBehind =
    liveRead === LiveReadStates.DONE && steady.showsDroppedRow;
  const shownLiveRead = doneButBehind ? LiveReadStates.MISSED : liveRead;
  const ordered = [...above, ...below];
  const selection = useInboxSelection(ordered, pageKey);
  const rowKeys = ordered.map(readRowKey);
  const showFold = below.length > 0;
  const [collapsed, setCollapsed] = useState(false);
  const fold = collapsed
    ? { firstHidden: above.length, reveal: () => setCollapsed(false) }
    : undefined;
  const caret = collapsed ? IconRotations.THREE_QUARTERS : IconRotations.NONE;
  const cursor = useInboxCursor(
    rowKeys,
    listsRef,
    history,
    (index) => {
      const item = ordered[index];
      if (item === undefined) {
        return;
      }
      void navigate({
        to: "/repos/$repoId/pulls/$prNumber",
        params: { repoId: item.repoId, prNumber: String(item.prNumber) },
      });
    },
    (index) => {
      const item = ordered[index];
      if (item !== undefined) {
        handleSelect(item, !selection.isSelected(item));
      }
    },
    fold,
  );
  const [allMatching, setAllMatching] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  // A matching read answers for the scope it started in: any change to the
  // scope moves the generation, and a read from an older one is dropped.
  const readGeneration = useRef(0);
  const { setSelected } = selection;
  // The scope and select mode belong to one page of one search, as the ticks do.
  const [scopedPageKey, setScopedPageKey] = useState(pageKey);
  if (scopedPageKey !== pageKey) {
    setScopedPageKey(pageKey);
    setCollapsed(false);
    setAllMatching(false);
    setSelectMode(false);
  }
  // Mount and a repeated run change no scope, so neither moves the generation.
  const generationPageKey = useRef(pageKey);
  useEffect(() => {
    if (generationPageKey.current === pageKey) {
      return;
    }
    generationPageKey.current = pageKey;
    readGeneration.current += 1;
  }, [pageKey]);
  // One row's tick or untick narrows the scope back to the page's ticks.
  const handleSelect = useCallback(
    (item: InboxItem, checked: boolean, range?: boolean): void => {
      readGeneration.current += 1;
      setAllMatching(false);
      setSelected(item, checked, range);
    },
    [setSelected],
  );
  const now = new Date();
  const aboveAges = above.map((item) => formatRowAge(t, item, sort, now));
  const belowAges = below.map((item) => formatRowAge(t, item, sort, now));
  const listsStyle: InboxListsStyle = { "--rows": ordered.length };
  if (collapsed && !showFold) {
    setCollapsed(false);
  }

  // Keyed on key moves: a re-read that shifts or removes the row never
  // scrolls, and moves focus only to give back what it dropped.
  useEffect(() => {
    if (cursorRowRef.current !== null) {
      focusCursorRow(cursorRowRef.current);
    }
  }, [cursor.moveCount]);

  // The row's menu returns focus to its trigger as it leaves; the heading
  // takes it on the next frame, and keeps it once the row is gone.
  const focusHeading = useCallback((options?: FocusOptions): void => {
    window.requestAnimationFrame(() => headingRef.current?.focus(options));
  }, []);

  const { handleRowFocus, handleListsFocus, handleListsBlur } =
    useKeepCursorFocus({
      listsRef,
      cursorRowRef,
      cursorRowKey: rowKeys[cursor.index],
      rowsLayout: `${above.map(readRowKey).join(" ")}|${below.map(readRowKey).join(" ")}`,
      setCursorRow: cursor.setCursorRow,
      focusHeading,
    });
  function handleFocus(event: FocusEvent<HTMLElement>): void {
    steady.holdForFocus();
    handleListsFocus(event);
  }
  function handleBlur(event: FocusEvent<HTMLElement>): void {
    steady.releaseFocus(event);
    handleListsBlur(event);
  }
  const handleRowFocusIn = useCallback(
    (item: InboxItem): void => handleRowFocus(readRowKey(item)),
    [handleRowFocus],
  );
  // The ticks come off the rows that went before the re-read lands, so the
  // bar never offers those rows again while the list still shows them.
  const { remove: removeSelected } = selection;
  const goneRows = useGoneRows({ params, items, archived });
  const { shownList, dropRows, restoreRows } = goneRows;
  const handleGone = useCallback(
    (gone: readonly InboxItem[]): void => {
      removeSelected(gone);
      release();
      setAllMatching(false);
      focusHeading();
      dropRows(gone);
    },
    [dropRows, focusHeading, release, removeSelected],
  );
  // Only the selection bar's actions end select mode; a row's own menu keeps it.
  const handleSelectionGone = useCallback(
    (gone: readonly InboxItem[]): void => {
      handleGone(gone);
      setSelectMode(false);
    },
    [handleGone],
  );
  const handleRowGone = useCallback(
    (item: InboxItem): void => handleGone([item]),
    [handleGone],
  );
  // One delete modal serves a row's menu and the selection bar.
  const handleDeleted = useCallback(
    (gone: readonly InboxItem[], scope: ArchiveScope): void => {
      if (scope === ArchiveScopes.SELECTION) {
        handleSelectionGone(gone);
      } else {
        handleGone(gone);
      }
    },
    [handleGone, handleSelectionGone],
  );
  const deletion = useInboxDelete({
    announce: toast.show,
    onDeleted: handleDeleted,
  });
  // The Undo whose restore is running; an archive made since keeps its own.
  const restoreSource = useRef<ToastAction | undefined>(undefined);
  const restoreList = useRef<InboxListSnapshot>({ params, items });
  const { showOutcome } = toast;
  const restoring = useInboxArchive({
    scope: ArchiveScopes.SELECTION,
    announce: (message) => {
      showOutcome(message, restoreSource.current);
    },
    announceRestoreFailed: (message, failed) => {
      showOutcome(
        message,
        restoreSource.current,
        buildUndo(failed, restoreList.current),
      );
    },
    onRemoved: (restored) => restoreRows(restored, restoreList.current),
  });
  const latestRestore = useLatestRef(restoring.archive);
  const showToast = toast.show;
  // The row that held the action may be gone by now, so the way back lives here.
  const buildUndo = useCallback(
    (gone: readonly InboxItem[], before: InboxListSnapshot): ToastAction => {
      const undo: ToastAction = {
        label: t("home.inbox.actions.undo"),
        hint: t("home.inbox.actions.undoHint"),
        run: () => {
          restoreSource.current = undo;
          restoreList.current = before;
          headingRef.current?.focus();
          void latestRestore.current(gone, InboxArchivedFilters.ONLY);
        },
      };
      return undo;
    },
    [latestRestore, t],
  );
  const announceArchived = useCallback(
    (message: string, gone: readonly InboxItem[]): void => {
      showToast(message, buildUndo(gone, shownList.current));
    },
    [buildUndo, showToast, shownList],
  );
  const archiving = useInboxArchive({
    scope: ArchiveScopes.SELECTION,
    announce: toast.show,
    announceArchived,
    onRemoved: handleSelectionGone,
  });
  const purge = useInboxPurge({ announce: toast.show });
  const { requestDelete } = deletion;
  const handleDelete = useCallback(
    (item: InboxItem): void => {
      requestDelete([item], ArchiveScopes.ROW);
    },
    [requestDelete],
  );
  const deletable = selection.selectedItems.filter(
    (item) => item.viewerCanDelete,
  );
  // One restore at a time: a second archive's Undo would meet the guard and do nothing.
  const archiveHeld = restoring.pending;
  const busy = deletion.busy || archiving.pending || archiveHeld || collecting;
  const deleteOpen = deletion.pending !== undefined;
  const deleteItems = deletion.pending?.items ?? NO_ROWS;
  const selectedCount = selection.selectedItems.length;
  const selecting = selectMode || selectedCount > 0;
  const matchingTotal = Math.max(total, ordered.length);
  const selectionText = readSelectionText(t, {
    selectedCount,
    allMatching,
    total: matchingTotal,
    cap: MATCHING_CAP,
  });

  // Every matching row, this page's ticks included, read page by page and
  // capped; the tally names what the read reached. Nothing comes back when
  // the scope moved under the read, or when its first page failed.
  async function collectSelected(): Promise<readonly InboxItem[] | undefined> {
    if (!allMatching) {
      return selection.selectedItems;
    }
    const generation = readGeneration.current;
    setCollecting(true);
    try {
      const rows = await listMatchingRows(queryClient, {
        params,
        total: matchingTotal,
        pageSize,
        cap: MATCHING_CAP,
      });
      if (generation !== readGeneration.current) {
        toast.show(t("home.inbox.select.readDropped"));
        return undefined;
      }
      if (rows.length === 0) {
        toast.show(t("home.inbox.select.readFailed"));
        return undefined;
      }
      return rows;
    } finally {
      setCollecting(false);
    }
  }

  function confirmPurge(): void {
    void purge.confirm();
  }

  function confirmDelete(): void {
    void deletion.confirm();
  }
  async function runArchive(): Promise<void> {
    const rows = await collectSelected();
    if (rows !== undefined) {
      await archiving.archive(rows, archived);
    }
  }
  async function runBulkDelete(): Promise<void> {
    const rows = await collectSelected();
    if (rows === undefined) {
      return;
    }
    const deletableRows = rows.filter((item) => item.viewerCanDelete);
    if (deletableRows.length === 0) {
      toast.show(t("home.inbox.select.noneDeletable", { count: rows.length }));
      return;
    }
    deletion.requestDelete(deletableRows, ArchiveScopes.SELECTION);
  }
  function archiveSelected(): void {
    void runArchive();
  }
  function requestBulkDelete(): void {
    void runBulkDelete();
  }
  function selectPage(checked: boolean): void {
    readGeneration.current += 1;
    setAllMatching(false);
    selection.selectPage(checked);
  }
  function selectAllMatching(): void {
    setAllMatching(true);
  }
  function startSelecting(): void {
    setSelectMode(true);
  }
  function clearAllMatching(): void {
    readGeneration.current += 1;
    setAllMatching(false);
  }
  // Clear unmounts the actions under the focused button; the heading takes it.
  function handleClear(): void {
    readGeneration.current += 1;
    selection.clear();
    setAllMatching(false);
    setSelectMode(false);
    focusHeading();
  }

  return (
    <section
      aria-labelledby="inbox-heading"
      className={styles["inbox"]}
      onClickCapture={goneRows.stopSecondClick}
      onPointerDownCapture={goneRows.recordPress}
    >
      <div className={styles["head"]}>
        <h2
          className={styles["heading"]}
          id="inbox-heading"
          ref={headingRef}
          tabIndex={-1}
        >
          <Icon name={IconNames.GIT_PULL_REQUEST} />
          {t("home.inbox.heading")}
        </h2>
        <Toast
          action={toast.action}
          aside={toast.aside}
          actionDisabled={restoring.pending}
          message={toast.message}
          shown={toast.shown}
          testId="inbox-toast"
          onActionLeft={focusHeading}
          onHold={toast.hold}
          onRelease={toast.release}
        />
        {controls}
      </div>
      <div className={styles["missing"]} data-testid="inbox-missing">
        {children}
      </div>
      <div
        className={styles["lists"]}
        data-first-load={firstLoad}
        hidden={ordered.length === 0}
        onBlur={handleBlur}
        onFocus={handleFocus}
        onPointerEnter={steady.handlePointerEnter}
        onPointerLeave={steady.handlePointerLeave}
        ref={listsRef}
        style={listsStyle}
      >
        <SelectionHeader
          allMatching={allMatching}
          allSelected={selection.allSelected}
          archived={archived}
          busy={busy}
          cap={MATCHING_CAP}
          deletableCount={deletable.length}
          liveRead={shownLiveRead}
          pageCount={ordered.length}
          selectedCount={selectedCount}
          selecting={selecting}
          someSelected={selection.someSelected}
          takeFocus={selectMode}
          total={matchingTotal}
          onArchive={archiveSelected}
          onClear={handleClear}
          onClearAllMatching={clearAllMatching}
          onDelete={requestBulkDelete}
          onSelectAllMatching={selectAllMatching}
          onSelectPage={selectPage}
          onStartSelecting={startSelecting}
        />
        {above.length === 0 ? null : (
          <ol className={styles["list"]}>
            {above.map((item, index) => (
              <InboxRow
                cursor={index === cursor.index}
                index={index}
                item={item}
                key={readRowKey(item)}
                age={aboveAges[index]}
                rowRef={index === cursor.index ? cursorRowRef : undefined}
                selected={selection.isSelected(item)}
                archived={archived}
                archiveHeld={archiveHeld}
                deleteHeld={collecting}
                onAnnounce={toast.show}
                onArchived={announceArchived}
                onDelete={handleDelete}
                onPurgeAttachments={purge.requestPurge}
                onFocusRow={handleRowFocusIn}
                onRemoved={handleRowGone}
                onSelectRow={handleSelect}
              />
            ))}
          </ol>
        )}
        {showFold ? (
          <Button
            className={styles["fold"]}
            id="inbox-fold"
            aria-controls="inbox-lower"
            aria-expanded={!collapsed}
            variant={ButtonVariants.GHOST}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              setCollapsed(!collapsed);
            }}
          >
            <span>{t("home.inbox.fold")}</span>
            <span className={styles["count"]}>{below.length}</span>
            <Icon name={IconNames.CARET_DOWN} rotation={caret} />
          </Button>
        ) : null}
        {showFold ? (
          <ol
            aria-labelledby="inbox-fold"
            id="inbox-lower"
            hidden={collapsed}
            className={styles["list"]}
          >
            {below.map((item, index) => (
              <InboxRow
                cursor={above.length + index === cursor.index}
                index={above.length + index}
                item={item}
                key={readRowKey(item)}
                age={belowAges[index]}
                rowRef={
                  above.length + index === cursor.index
                    ? cursorRowRef
                    : undefined
                }
                selected={selection.isSelected(item)}
                archived={archived}
                archiveHeld={archiveHeld}
                deleteHeld={collecting}
                onAnnounce={toast.show}
                onArchived={announceArchived}
                onDelete={handleDelete}
                onPurgeAttachments={purge.requestPurge}
                onFocusRow={handleRowFocusIn}
                onRemoved={handleRowGone}
                onSelectRow={handleSelect}
              />
            ))}
          </ol>
        ) : null}
      </div>
      <DeleteModal
        busy={deletion.busy}
        cancel={deletion.cancel}
        confirm={confirmDelete}
        items={deleteItems}
        open={deleteOpen}
      />
      {purge.pending === undefined ? null : (
        <PurgeAttachmentsModal
          busy={purge.busy}
          cancel={purge.cancel}
          confirm={confirmPurge}
          item={purge.pending}
        />
      )}
      <p
        aria-atomic="true"
        aria-live="polite"
        className="sr-only"
        data-testid="selection-status"
        role="status"
      >
        {selectionText}
      </p>
      <LiveReadStatus liveRead={shownLiveRead} />
    </section>
  );
}

const NO_ROWS: readonly InboxItem[] = [];

/**
 * Whether the row entrance is armed. A move inside the app has not resolved
 * when its page first renders, so the router still names the page the
 * reviewer came from; a document load renders on the page it resolved, and
 * so does a list that first appears there later, when an empty Inbox gets
 * its first rows. Rows that take a failed read's place never arm it.
 */
function useFirstLoad(recovered: boolean): boolean {
  const router = useRouter();
  const [firstLoad, setFirstLoad] = useState(() => {
    const { location, resolvedLocation } = router.state;
    const rendersWhereItResolved =
      resolvedLocation === undefined || resolvedLocation.href === location.href;
    const arms = rendersWhereItResolved && !recovered;
    return arms;
  });
  useEffect(() => {
    if (!firstLoad) {
      return undefined;
    }
    const timer = window.setTimeout(
      () => setFirstLoad(false),
      FIRST_LOAD_SETTLE_MS,
    );

    return () => window.clearTimeout(timer);
  }, [firstLoad]);
  return firstLoad;
}
