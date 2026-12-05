import { useCallback, useState, type RefObject } from "react";

import { useScrollSpy, type ScrollSpySync } from "@web/hooks/useScrollSpy";
import type { ChangedFile } from "../changed-files/types";
import { READING_LINE_OFFSET_PX } from "./consts";
import { isPageAtEnd, readBarBottom, toFileRowId } from "./utils";

export interface CurrentFile {
  /** The shown file at the reading line; the first shown file while none is on screen. */
  readonly current: string | undefined;
  /** Names a file the reader jumped to, which may sit too low on the page to reach the line. */
  readonly markCurrent: (path: string) => void;
}

function removeNothing(): void {
  // No jump here flies: a scroll always leaves an event to read.
}

/** No jump on this page animates, so the spy never has one to wait out. */
const NEVER_HELD: Pick<ScrollSpySync, "isHeld" | "subscribeHoldEnded"> = {
  isHeld: () => false,
  subscribeHoldEnded: () => removeNothing,
};

/**
 * Follows the reader down the list. The current file is the one a line just
 * under the pinned track bar crosses, or the next one down while the line is
 * above the list; the shared spy reads the rows once per animation frame. A
 * file the reader jumped to stands at the page's end, where it can sit below
 * the line with no way to reach it.
 */
export function useCurrentFile(
  files: readonly ChangedFile[],
  barRef: RefObject<HTMLElement | null>,
): CurrentFile {
  const [currentRowId, setCurrentRowId] = useState<string>();
  const rowIds = files.map((file) => toFileRowId(file.path));

  useScrollSpy(
    rowIds,
    setCurrentRowId,
    () => readBarBottom(barRef.current) + READING_LINE_OFFSET_PX,
    undefined,
    {
      ...NEVER_HELD,
      readActive: () => currentRowId,
      clearActive: () => {
        setCurrentRowId(undefined);
      },
      isExact: () => true,
      isAtPageEnd: isPageAtEnd,
    },
  );

  const markCurrent = useCallback((path: string) => {
    setCurrentRowId(toFileRowId(path));
  }, []);
  const shown = files.find((file) => toFileRowId(file.path) === currentRowId);

  return { current: (shown ?? files[0])?.path, markCurrent };
}
