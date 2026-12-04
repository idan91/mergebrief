import { useCallback, useRef, useState } from "react";

import {
  FilesReadStates,
  type FilesReading,
  type FilesReadingInput,
} from "./types";
import { useArrival } from "./useArrival";
import { useDiffFiles } from "./useDiffFiles";
import { useDiffViewChoice } from "./useDiffViewChoice";
import { useFileJumps } from "./useFileJumps";
import { useFileKeys } from "./useFileKeys";
import { useFilesFilter } from "./useFilesFilter";
import { useOpenFiles } from "./useOpenFiles";
import { toggleMember } from "./utils";

const NO_FOLDERS: ReadonlySet<string> = new Set();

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
  diffSearch,
  clearDiffParam,
}: FilesReadingInput): FilesReading {
  const read = useDiffFiles({ repoId, prNumber, span });
  const arrival = useArrival(read.state);
  const filter = useFilesFilter(read.allTree);
  const { files } = filter;
  const openFiles = useOpenFiles(files, read.summary.opensByDefault);
  const railFilterRef = useRef<HTMLInputElement>(null);
  const listFilterRef = useRef<HTMLInputElement>(null);
  const { findFailedReadTarget } = read;
  // One identity for the page's life: the list's ref is keyed on it.
  const findListFocusTarget = useCallback(
    () => listFilterRef.current ?? findFailedReadTarget(),
    [findFailedReadTarget],
  );
  const [closedFolders, setClosedFolders] = useState(NO_FOLDERS);
  const { current, showFile, returnToListTop } = useFileJumps({
    files,
    barRef,
    filesRef: read.filesRef,
    openFile: openFiles.openFile,
  });
  const viewChoice = useDiffViewChoice({
    search: diffSearch,
    clearDiffParam,
    current,
    listed: read.state === FilesReadStates.READY,
  });

  const toggleFolder = useCallback((path: string) => {
    setClosedFolders((closed) => toggleMember(closed, path));
  }, []);
  const changeQuery = (next: string) => {
    const startsFiltering = filter.query.trim() === "" && next.trim() !== "";
    if (startsFiltering) {
      setClosedFolders(NO_FOLDERS);
    }
    filter.setQuery(next);
    returnToListTop();
  };

  useFileKeys({
    files,
    current,
    onShowFile: showFile,
    onToggleView: viewChoice.toggleView,
    canSwitchView: viewChoice.canSwitchView,
    filterRefs: [railFilterRef, listFilterRef],
  });

  return {
    state: read.state,
    arrival,
    landing: read.landing,
    summary: read.summary,
    planKey: read.planKey,
    files,
    tree: filter.tree,
    totals: filter.totals,
    tally: {
      shown: files.length,
      total: read.allFiles.length,
      isFiltering: filter.isFiltering,
    },
    query: filter.query,
    shownQuery: filter.shownQuery,
    changeQuery,
    current,
    showFile,
    openByPath: openFiles.openByPath,
    allOpen: openFiles.allOpen,
    toggleFile: openFiles.toggleFile,
    toggleAll: openFiles.toggleAll,
    closedFolders,
    toggleFolder,
    filesRef: read.filesRef,
    unavailableRef: read.unavailableRef,
    retryRef: read.retryRef,
    findFailedReadTarget,
    findListFocusTarget,
    railFilterRef,
    listFilterRef,
    ...viewChoice,
  };
}
