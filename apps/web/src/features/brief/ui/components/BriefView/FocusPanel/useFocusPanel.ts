import { useCallback, useEffect, useState } from "react";

import {
  ViewportBands,
  type ViewportBand,
} from "@web/hooks/useViewportBoundary";
import type { ReadingPositionStore } from "../reading/reading-position";
import type { FocusPanelControl } from "../types";

export interface FocusPanelOptions {
  position: ReadingPositionStore;
  focusMode: boolean;
  band: ViewportBand;
}

/**
 * On desktop the panel opens on entering focus mode and on entering any
 * group, returning to one included; a close holds only while the reader
 * stays in that group. Below the tablet breakpoint it is a modal sheet that
 * opens only on request, and crossing the breakpoint closes it while the
 * desktop choice waits unchanged. The S key's change is instant: it holds
 * only while the panel stays as S left it, so a later open by a group change
 * or a pointer animates again, and crossing the breakpoint or entering or
 * leaving focus mode forgets it.
 */
export function useFocusPanel({
  position,
  focusMode,
  band,
}: FocusPanelOptions): FocusPanelControl {
  const sheet = band === ViewportBands.NARROW;
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [wasFocusMode, setWasFocusMode] = useState(focusMode);
  const [lastBand, setLastBand] = useState(band);
  const [instantOpen, setInstantOpen] = useState<boolean | undefined>(
    undefined,
  );
  if (focusMode !== wasFocusMode) {
    setWasFocusMode(focusMode);
    setInstantOpen(undefined);
    if (focusMode) {
      setDesktopOpen(true);
      setSheetOpen(false);
    }
  }
  if (band !== lastBand) {
    setLastBand(band);
    setSheetOpen(false);
    setInstantOpen(undefined);
  }

  useEffect(
    () =>
      position.subscribe((next, previous) => {
        if (next.activeGroupId !== previous.activeGroupId) {
          setDesktopOpen(true);
        }
      }),
    [position],
  );

  const open = sheet ? sheetOpen : desktopOpen;
  const setOpen = useCallback(
    (next: boolean, instantly = false) => {
      setInstantOpen(instantly ? next : undefined);
      if (sheet) {
        setSheetOpen(next);
      } else {
        setDesktopOpen(next);
      }
    },
    [sheet],
  );
  const toggleInstantly = useCallback(
    () => setOpen(!open, true),
    [open, setOpen],
  );
  const close = useCallback(() => setOpen(false), [setOpen]);
  const instant = instantOpen === open;

  return { open, sheet, instant, setOpen, toggleInstantly, close };
}
