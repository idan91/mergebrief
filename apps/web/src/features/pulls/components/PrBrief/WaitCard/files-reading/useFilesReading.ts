import { useQuery } from "@tanstack/react-query";
import {
  useCallback,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

import { useDiffRetryLanding } from "@web/features/brief";
import { buildPrDiffQueryOptions } from "../../../../queries";
import { deriveChangedFiles, sumChangedFiles } from "../changed-files";
import {
  buildFileTree,
  filterFileTree,
  flattenFileTree,
} from "../changed-files/tree";
import type { ChangedFile } from "../changed-files/types";
import type { FilesReading, FilesReadingInput, OpenByPath } from "./types";
import { useCurrentFile } from "./useCurrentFile";
import { useFileKeys } from "./useFileKeys";
import {
  readBarBottom,
  readOpen,
  selectFilesReadState,
  setEveryOpen,
  summarizeChangedFiles,
  toFileRowId,
} from "./utils";

const NO_FILES: readonly ChangedFile[] = [];
const NOTHING_TOGGLED: OpenByPath = {};
const NO_FOLDERS: ReadonlySet<string> = new Set();
const INSTANT_TO_START = { block: "start", behavior: "instant" } as const;
/** Frames a jump keeps re-landing for; the measured shift arrives on the third. */
const SETTLE_FRAMES = 5;

/**
 * Lands an element's top under the track, at once. Diffs skipped off screen
 * take their real height as the jump brings them near, which moves the
 * element after it has landed: 8px on the third frame after a 48,000px jump.
 * A pass on each of the next frames holds it there.
 */
function jumpToStart(element: Element, settleFrames = SETTLE_FRAMES): void {
  element.scrollIntoView(INSTANT_TO_START);
  if (settleFrames > 0) {
    window.requestAnimationFrame(() => {
      jumpToStart(element, settleFrames - 1);
    });
  }
}

function toggleMember(
  members: ReadonlySet<string>,
  member: string,
): ReadonlySet<string> {
  const next = new Set(members);
  if (!next.delete(member)) {
    next.add(member);
  }
  return next;
}

/**
 * A PR's changed files for the wait page: the diff read, the filter, which
 * files are open, which folders are closed and where the reader is. The page
 * calls it once, so the rail and the list draw the same answer.
 */
export function useFilesReading({
  repoId,
  prNumber,
  span,
  barRef,
}: FilesReadingInput): FilesReading {
  const base = span?.base ?? "";
  const head = span?.head ?? "";
  const diff = useQuery({
    ...buildPrDiffQueryOptions(repoId, prNumber, base, head),
    enabled: span !== undefined,
  });
  const filesRef = useRef<HTMLDivElement>(null);
  const unavailableRef = useRef<HTMLParagraphElement>(null);
  const railFilterRef = useRef<HTMLInputElement>(null);
  const listFilterRef = useRef<HTMLInputElement>(null);
  const landing = useDiffRetryLanding(
    diff,
    () => filesRef.current ?? unavailableRef.current,
  );
  // Parsed once per diff: the wait page re-renders on every status poll.
  const allFiles = useMemo(
    () => (diff.data === undefined ? NO_FILES : deriveChangedFiles(diff.data)),
    [diff.data],
  );
  const summary = useMemo(() => summarizeChangedFiles(allFiles), [allFiles]);
  const allTree = useMemo(
    () => buildFileTree(allFiles, summary.root),
    [allFiles, summary.root],
  );

  const [query, setQuery] = useState("");
  // A filter that widens mounts every table it brings back, 155 ms for 4,450
  // rows on a desktop: the field takes the keystroke first and the files follow.
  const shownQuery = useDeferredValue(query);
  const isFiltering = shownQuery.trim() !== "";
  const tree = useMemo(
    () => filterFileTree(allTree, shownQuery),
    [allTree, shownQuery],
  );
  const files = useMemo(() => flattenFileTree(tree), [tree]);
  const totals = useMemo(() => sumChangedFiles(files), [files]);

  const [openByPath, setOpenByPath] = useState(NOTHING_TOGGLED);
  const [closedFolders, setClosedFolders] = useState(NO_FOLDERS);
  const { current, markCurrent } = useCurrentFile(files, barRef);
  const { opensByDefault } = summary;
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
  const toggleFolder = useCallback((path: string) => {
    setClosedFolders((closed) => toggleMember(closed, path));
  }, []);
  // Stable, so a status poll re-renders no memoized tree row.
  const showFile = useCallback(
    (path: string) => {
      // Before the jump: a file that opens below the page's last screen is out of reach until its diff gives the page its height.
      flushSync(() => {
        setOpenByPath((toggled) =>
          readOpen(toggled, path, opensByDefault)
            ? toggled
            : { ...toggled, [path]: true },
        );
      });
      const row = document.getElementById(toFileRowId(path));
      if (row !== null) {
        jumpToStart(row);
      }
      markCurrent(path);
    },
    [markCurrent, opensByDefault],
  );
  const changeQuery = (next: string) => {
    const startsFiltering = query.trim() === "" && next.trim() !== "";
    if (startsFiltering) {
      setClosedFolders(NO_FOLDERS);
    }
    setQuery(next);
    const list = filesRef.current;
    const isPastListTop =
      list !== null &&
      list.getBoundingClientRect().top < readBarBottom(barRef.current);
    if (isPastListTop) {
      list.scrollIntoView(INSTANT_TO_START);
    }
  };

  useFileKeys({
    files,
    current,
    onShowFile: showFile,
    filterRefs: [railFilterRef, listFilterRef],
  });

  return {
    state: selectFilesReadState({
      hasSpan: span !== undefined,
      isPending: diff.isPending,
      canRetry: landing.retry !== undefined,
      isError: diff.isError,
      fileCount: allFiles.length,
    }),
    landing,
    summary,
    planKey: `pr-diff:${repoId}:${String(prNumber)}:${base}:${head}`,
    files,
    tree,
    totals,
    tally: { shown: files.length, total: allFiles.length, isFiltering },
    query,
    shownQuery: shownQuery.trim(),
    changeQuery,
    current,
    showFile,
    openByPath,
    allOpen,
    toggleFile,
    toggleAll,
    closedFolders,
    toggleFolder,
    filesRef,
    unavailableRef,
    railFilterRef,
    listFilterRef,
  };
}
