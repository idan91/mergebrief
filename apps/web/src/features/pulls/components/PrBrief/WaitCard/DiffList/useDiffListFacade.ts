import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState, type RefObject } from "react";

import { useDiffRetryLanding } from "@web/features/brief";
import { buildPrDiffQueryOptions } from "../../../../queries";
import type { Span } from "../../../../utils/briefRouteState";
import { deriveChangedFiles } from "../changed-files";
import type { ChangedFile } from "../changed-files/types";
import type { ChangedFilesSummary, OpenByPath } from "./types";
import { readOpen, setEveryOpen, summarizeChangedFiles } from "./utils";

export interface DiffListInput {
  repoId: string;
  prNumber: number;
  span: Span;
}

export interface DiffListFacade {
  readonly isPending: boolean;
  /** The read failed for good, or answered a diff with no file in it. */
  readonly isUnavailable: boolean;
  readonly landing: ReturnType<typeof useDiffRetryLanding>;
  readonly files: readonly ChangedFile[];
  readonly summary: ChangedFilesSummary;
  /** Scopes the token plan to this PR span. */
  readonly planKey: string;
  readonly openByPath: OpenByPath;
  readonly allOpen: boolean;
  readonly toggleFile: (path: string) => void;
  readonly toggleAll: () => void;
  /** Where focus lands when a retried read brings the diff. */
  readonly filesRef: RefObject<HTMLDivElement | null>;
  /** Where focus lands when a retried read fails for good. */
  readonly unavailableRef: RefObject<HTMLParagraphElement | null>;
}

const NO_FILES: readonly ChangedFile[] = [];
const NOTHING_TOGGLED: OpenByPath = {};

export function useDiffListFacade({
  repoId,
  prNumber,
  span,
}: DiffListInput): DiffListFacade {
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
    isUnavailable: diff.isError || files.length === 0,
    landing,
    files,
    summary,
    planKey: `pr-diff:${repoId}:${String(prNumber)}:${span.base}:${span.head}`,
    openByPath,
    allOpen,
    toggleFile,
    toggleAll,
    filesRef,
    unavailableRef,
  };
}
