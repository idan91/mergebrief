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
  openFile,
}: FileJumpsInput): FileJumps {
  const { current, markCurrent } = useCurrentFile(files, barRef);
  const { jumpTo, cancelJump } = useSettledJump();

  // Stable, so a status poll re-renders no memoized tree row.
  const showFile = useCallback(
    (path: string) => {
      // A file below the page's last screen reaches the track only once its diff
      // has given the page its height. It opens with this event's commit, ahead
      // of the next frame, and the jump lands again on that frame.
      openFile(path);
      const row = document.getElementById(toFileRowId(path));
      if (row !== null) {
        jumpTo(row);
      }
      markCurrent(path);
    },
    [jumpTo, markCurrent, openFile],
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
