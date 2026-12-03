import type { RefObject } from "react";
import type { ValueOf } from "types/utils";

import type { useDiffRetryLanding } from "@web/features/brief";
import type { BriefChunkSize } from "@web/utils/diffTokens/types";
import type { Span } from "../../../../utils/briefRouteState";
import type {
  ChangedFile,
  ChangedFilesTotals,
  FileTreeNode,
} from "../changed-files/types";

/** The reader's own toggles by file path; a file absent here follows the default. */
export type OpenByPath = Readonly<Record<string, boolean>>;

/** What the page knows about a PR's files before it draws one row. */
export interface ChangedFilesSummary {
  readonly totals: ChangedFilesTotals;
  /** The deepest folder every file sits under, empty when they share none. */
  readonly root: string;
  /** The most lines one file changes: the change bar that fills its track. */
  readonly largestChange: number;
  readonly chunkSizes: BriefChunkSize[];
  readonly opensByDefault: boolean;
}

export const FilesReadStates = {
  /** No span is known yet, so nothing is read. */
  IDLE: "idle",
  PENDING: "pending",
  /** The read timed out and offers a retry. */
  TIMED_OUT: "timed-out",
  /** The read failed for good, or answered a diff with no file in it. */
  UNAVAILABLE: "unavailable",
  READY: "ready",
} as const;
export type FilesReadState = ValueOf<typeof FilesReadStates>;

/** What settles a read's state; the first that holds, in the order listed, wins. */
export interface FilesReadFacts {
  readonly hasSpan: boolean;
  readonly isPending: boolean;
  readonly canRetry: boolean;
  readonly isError: boolean;
  readonly fileCount: number;
}

/** How many files the filter leaves, of how many the PR changes. */
export interface FilesTally {
  readonly shown: number;
  readonly total: number;
  readonly isFiltering: boolean;
}

export interface FilesReadingInput {
  repoId: string;
  prNumber: number;
  /** Unknown on a first brief: nothing is read until it is known. */
  span: Span | undefined;
  /** The pinned track bar the files scroll under; absent while no bar is drawn. */
  barRef: RefObject<HTMLElement | null>;
}

/** A PR's changed files as the wait page reads them: one state the rail and the list both draw. */
export interface FilesReading {
  readonly state: FilesReadState;
  readonly landing: ReturnType<typeof useDiffRetryLanding>;
  /** Over every file, whatever the filter shows. */
  readonly summary: ChangedFilesSummary;
  /** Scopes the token plan to this PR span. */
  readonly planKey: string;
  /** The files the filter leaves, in the order the tree lists them. */
  readonly files: readonly ChangedFile[];
  /** The same files as folders. */
  readonly tree: readonly FileTreeNode[];
  readonly totals: ChangedFilesTotals;
  readonly tally: FilesTally;
  /** The filter as typed; the files follow it a render behind. */
  readonly query: string;
  /** The filter the files reflect. */
  readonly shownQuery: string;
  readonly changeQuery: (query: string) => void;
  /** The file under the reading line, the first shown file until one reaches it. */
  readonly current: string | undefined;
  /** Opens a file and brings its row under the track, without moving focus. */
  readonly showFile: (path: string) => void;
  readonly openByPath: OpenByPath;
  /** Every shown file is open. */
  readonly allOpen: boolean;
  readonly toggleFile: (path: string) => void;
  /** Opens or folds every shown file. */
  readonly toggleAll: () => void;
  readonly closedFolders: ReadonlySet<string>;
  readonly toggleFolder: (path: string) => void;
  /** The list: where a retried read's focus lands, and what a filter scrolls back to. */
  readonly filesRef: RefObject<HTMLDivElement | null>;
  /** Where focus lands when a retried read fails for good. */
  readonly unavailableRef: RefObject<HTMLParagraphElement | null>;
  /** The rail's filter field, drawn above the mobile breakpoint. */
  readonly railFilterRef: RefObject<HTMLInputElement | null>;
  /** The list's filter field, drawn at the mobile breakpoint and under. */
  readonly listFilterRef: RefObject<HTMLInputElement | null>;
}
