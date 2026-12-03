import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useRef } from "react";

import { useDiffRetryLanding } from "@web/features/brief";
import { buildPrDiffQueryOptions } from "../../../../queries";
import { deriveChangedFiles } from "../changed-files";
import { buildFileTree } from "../changed-files/tree";
import type { ChangedFile } from "../changed-files/types";
import type { DiffFiles, DiffFilesInput } from "./types";
import { selectFilesReadState, summarizeChangedFiles } from "./utils";

const NO_FILES: readonly ChangedFile[] = [];

/** Reads one PR span's diff and shapes it as files; nothing is read until the span is known. */
export function useDiffFiles({
  repoId,
  prNumber,
  span,
}: DiffFilesInput): DiffFiles {
  const base = span?.base ?? "";
  const head = span?.head ?? "";
  const diff = useQuery({
    ...buildPrDiffQueryOptions(repoId, prNumber, base, head),
    enabled: span !== undefined,
    // A push mid-wait moves the span. The last diff's files stay until the
    // new one lands, so the rail, the list and the reader's focus all hold.
    placeholderData: keepPreviousData,
  });
  const filesRef = useRef<HTMLDivElement>(null);
  const unavailableRef = useRef<HTMLParagraphElement>(null);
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
  const state = selectFilesReadState({
    hasSpan: span !== undefined,
    isPending: diff.isPending,
    canRetry: landing.retry !== undefined,
    isError: diff.isError,
    fileCount: allFiles.length,
  });

  return {
    state,
    landing,
    allFiles,
    summary,
    allTree,
    // The key leaves the span out. The files shown outlive a span change,
    // and a re-keyed plan would ask for their colours again.
    planKey: `pr-diff:${repoId}:${String(prNumber)}`,
    filesRef,
    unavailableRef,
  };
}
