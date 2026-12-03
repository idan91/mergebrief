import { useCallback, useState } from "react";
import { flushSync } from "react-dom";

import type { ChangedFile } from "../changed-files/types";
import type { OpenByPath, OpenFiles } from "./types";
import { readOpen, setEveryOpen } from "./utils";

const NOTHING_TOGGLED: OpenByPath = {};

/** Which of the shown files are open: the reader's toggles over the PR's default. */
export function useOpenFiles(
  files: readonly ChangedFile[],
  opensByDefault: boolean,
): OpenFiles {
  const [openByPath, setOpenByPath] = useState(NOTHING_TOGGLED);
  const allOpen = files.every((file) =>
    readOpen(openByPath, file.path, opensByDefault),
  );

  // Stable, so a toggle re-renders the one memoized row whose `open` changed.
  const toggleFile = useCallback(
    (path: string) => {
      setOpenByPath((toggled) => ({
        ...toggled,
        [path]: !readOpen(toggled, path, opensByDefault),
      }));
    },
    [opensByDefault],
  );
  const toggleAll = () => {
    setOpenByPath((toggled) => ({
      ...toggled,
      ...setEveryOpen(files, !allOpen),
    }));
  };
  const openNow = useCallback(
    (path: string) => {
      flushSync(() => {
        setOpenByPath((toggled) =>
          readOpen(toggled, path, opensByDefault)
            ? toggled
            : { ...toggled, [path]: true },
        );
      });
    },
    [opensByDefault],
  );

  return { openByPath, allOpen, toggleFile, toggleAll, openNow };
}
