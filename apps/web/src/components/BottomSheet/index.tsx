import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

import { useBodyScrollLock } from "@web/hooks/useBodyScrollLock";
import { FOCUSABLE_SELECTOR, useFocusTrap } from "@web/hooks/useFocusTrap";
import { SHEET_FOCUS_SELECTOR } from "./consts";
import {
  BottomSheetDragReleases,
  BottomSheetHeights,
  type BottomSheetDragRelease,
  type BottomSheetHeight,
} from "./types";
import { useBottomSheetDrag } from "./useBottomSheetDrag";
import { useBottomSheetLeave } from "./useBottomSheetLeave";
import styles from "./BottomSheet.module.scss";

export interface BottomSheetProps {
  label: string;
  /** Names the scrim, which is a tap target with no text of its own. */
  closeLabel: string;
  close: () => void;
  id?: string;
  testId?: string;
  /**
   * Where focus lands on open. Defaults to the control marked
   * `data-sheet-focus`, else the first control after the handle, else the
   * dialog itself.
   */
  initialFocusSelector?: string;
  children: ReactNode;
}

function findInitialFocus(
  dialog: HTMLElement,
  selector: string | undefined,
): HTMLElement | undefined {
  const marked = dialog.querySelector<HTMLElement>(
    selector ?? SHEET_FOCUS_SELECTOR,
  );
  if (marked !== null) {
    return marked;
  }
  // The handle is the dialog's first control; focus belongs to the content.
  const [, firstControl] =
    dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  return firstControl;
}

/**
 * A modal sheet rising from the bottom edge, opening at half height with a
 * handle to the full height: a tap toggles it, a drag pulls the sheet down.
 * Mounted = open; the caller owns the open state, and a close the sheet
 * itself hears (scrim, Escape, a drag down) reaches `close` after its exit.
 * Through that exit the sheet is inert and holds no focus; the caller's
 * `close` says where focus lands, and asks `hasReaderFocusedElsewhere`
 * before it moves one. A surface pinned above it sets --bottom-sheet-offset.
 */
export function BottomSheet({
  label,
  closeLabel,
  close,
  id,
  testId,
  initialFocusSelector,
  children,
}: BottomSheetProps) {
  const { t } = useTranslation();
  const [height, setHeight] = useState<BottomSheetHeight>(
    BottomSheetHeights.HALF,
  );
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onTrapKeyDown = useFocusTrap(dialogRef);
  const { leaving, leave } = useBottomSheetLeave(dialogRef, close);
  const drag = useBottomSheetDrag({
    sheetRef: dialogRef,
    height,
    onRelease: applyDragRelease,
  });
  useBodyScrollLock(true);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const target = findInitialFocus(dialog, initialFocusSelector);
    (target ?? dialog).focus();
    // Focus lands once, on open.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (leaving) {
      return;
    }

    if (event.key === "Escape") {
      event.stopPropagation();
      leave();
      return;
    }
    onTrapKeyDown(event);
  }

  function applyDragRelease(release: BottomSheetDragRelease) {
    if (leaving) {
      return;
    }

    if (release === BottomSheetDragReleases.DISMISS) {
      leave();
    } else if (release === BottomSheetDragReleases.SHRINK) {
      setHeight(BottomSheetHeights.HALF);
    } else if (release === BottomSheetDragReleases.EXPAND) {
      setHeight(BottomSheetHeights.FULL);
    }
  }

  const full = height === BottomSheetHeights.FULL;
  const toggleHeight = (event: MouseEvent<HTMLButtonElement>) => {
    if (drag.takeDragClick(event)) {
      return;
    }
    setHeight(full ? BottomSheetHeights.HALF : BottomSheetHeights.FULL);
  };
  const state = leaving ? "closing" : "open";
  const leavingAttr = leaving ? "" : undefined;
  // A sheet sent away mid-drag leaves from under the finger: following the
  // drag would hold it still, with its transition off, until it unmounts.
  const followsDrag = drag.dragging && !leaving;
  const draggingAttr = followsDrag ? "" : undefined;
  const handleLabel = full
    ? t("shell.sheet.shrinkToHalf")
    : t("shell.sheet.expandToFull");

  return (
    <>
      {/* oxlint-disable-next-line house/no-raw-button -- full-viewport scrim: a tap target with no chrome */}
      <button
        aria-label={closeLabel}
        className={styles["scrim"]}
        data-state={state}
        inert={leaving}
        type="button"
        onClick={leave}
      />
      {/* The keydown is the dialog's Tab trap and Escape, not an interaction of its own. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        aria-label={label}
        aria-modal="true"
        className={styles["sheet"]}
        data-dragging={draggingAttr}
        data-height={height}
        data-sheet-leaving={leavingAttr}
        data-state={state}
        data-testid={testId}
        id={id}
        inert={leaving}
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        {/* oxlint-disable-next-line house/no-raw-button -- the sheet's grab handle: a pill, not a labelled control */}
        <button
          aria-expanded={full}
          aria-label={handleLabel}
          className={styles["handle"]}
          type="button"
          onClick={toggleHeight}
          onPointerCancel={drag.cancel}
          onPointerDown={drag.start}
          onPointerMove={drag.move}
          onPointerUp={drag.end}
        />
        {children}
      </div>
    </>
  );
}
