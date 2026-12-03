import { useCallback } from "react";

import { INSTANT_TO_START } from "./consts";
import type { FileJumps, FileJumpsInput } from "./types";
import { useCurrentFile } from "./useCurrentFile";
import { useSettledJump } from "./useSettledJump";
import { readBarBottom, toFileRowId } from "./utils";

/** The file the reader is on, and the jumps that move the page to a file or back to the list's top. */
export function useFileJumps({
  files,
  barRef,
  filesRef,
  openNow,
}: FileJumpsInput): FileJumps {
  const { current, markCurrent } = useCurrentFile(files, barRef);
  const { jumpTo, cancelJump } = useSettledJump();

  // Stable, so a status poll re-renders no memoized tree row.
  const showFile = useCallback(
    (path: string) => {
      // Before the jump: a file that opens below the page's last screen is out of reach until its diff gives the page its height.
      openNow(path);
      const row = document.getElementById(toFileRowId(path));
      if (row !== null) {
        jumpTo(row);
      }
      markCurrent(path);
    },
    [jumpTo, markCurrent, openNow],
  );
  const returnToListTop = () => {
    cancelJump();
    const list = filesRef.current;
    const isPastListTop =
      list !== null &&
      list.getBoundingClientRect().top < readBarBottom(barRef.current);
    if (isPastListTop) {
      list.scrollIntoView(INSTANT_TO_START);
    }
  };

  return { current, showFile, returnToListTop };
}
