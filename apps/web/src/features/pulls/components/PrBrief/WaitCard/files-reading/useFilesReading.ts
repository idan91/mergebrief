import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";

import { useDiffRetryLanding } from "@web/features/brief";
import { buildPrDiffQueryOptions } from "../../../../queries";
import type { Span } from "../../../../utils/briefRouteState";
import { deriveChangedFiles } from "../changed-files";
import type { ChangedFile } from "../changed-files/types";
import type { OpenByPath } from "./types";
import { readOpen, setEveryOpen, summarizeChangedFiles } from "./utils";

export interface DiffListFacadeParams {
  repoId: string;
  prNumber: number;
  span: Span;
}

const NO_FILES: readonly ChangedFile[] = [];
const NOTHING_TOGGLED: OpenByPath = {};

export function useDiffListFacade({
  repoId,
  prNumber,
  span,
}: DiffListFacadeParams) {
  const diff = useQuery(
    buildPrDiffQueryOptions(repoId, prNumber, span.base, span.head),
  );
  const filesRef = useRef<HTMLDivElement>(null);
  const unavailableRef = useRef<HTMLParagraphElement>(null);
  const landing = useDiffRetryLanding(
    diff,
    () => filesRef.current ?? unavailableRef.current,
  );
  // Parsed once per diff: the wait page re-renders on every status poll.
  const files = useMemo(
    () => (diff.data === undefined ? NO_FILES : deriveChangedFiles(diff.data)),
    [diff.data],
  );
  const summary = useMemo(() => summarizeChangedFiles(files), [files]);
  const [openByPath, setOpenByPath] = useState(NOTHING_TOGGLED);
  const { opensByDefault } = summary;
  const allOpen = files.every((file) =>
    readOpen(openByPath, file.path, opensByDefault),
  );

  // Stable, so a toggle re-renders the one memoized row whose `open` changed.
  const toggleFile = useCallback(
    (path: string) => {
      setOpenByPath((current) => ({
        ...current,
        [path]: !readOpen(current, path, opensByDefault),
      }));
    },
    [opensByDefault],
  );
  const toggleAll = () => {
    setOpenByPath(setEveryOpen(files, !allOpen));
  };

  return {
    isPending: diff.isPending,
    // The read failed for good, or answered a diff with no file in it.
    isUnavailable: diff.isError || files.length === 0,
    landing,
    files,
    summary,
    // Scopes the token plan to this PR span.
    planKey: `pr-diff:${repoId}:${String(prNumber)}:${span.base}:${span.head}`,
    openByPath,
    allOpen,
    toggleFile,
    toggleAll,
    // Where focus lands when a retried read brings the diff, or fails for good.
    filesRef,
    unavailableRef,
  };
}
