import type { AnimationEvent, RefCallback, RefObject } from "react";
import type { ValueOf } from "types/utils";

import type { DiffView } from "@web/components/DiffRows/types";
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

/** What a span's read says about the diff it shows in place of its own. */
export interface KeptDiffFacts {
  /** The diff shown is the last span's, held while this span's loads. */
  readonly isPlaceholderData: boolean;
  /** Reads of this span that failed. */
  readonly errorUpdateCount: number;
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
  /** The `diff` URL param: a deep link, absent once the reader chooses. */
  diffSearch: DiffView | undefined;
  /** Drops `diff` from the URL so the stored view is what shows. */
  clearDiffParam: (() => void) | undefined;
}

export interface DiffFilesInput {
  repoId: string;
  prNumber: number;
  span: Span | undefined;
}

/** One PR span's diff as files, whatever a filter later shows of them. */
export interface DiffFiles {
  readonly state: FilesReadState;
  readonly landing: ReturnType<typeof useDiffRetryLanding>;
  readonly allFiles: readonly ChangedFile[];
  readonly summary: ChangedFilesSummary;
  readonly allTree: readonly FileTreeNode[];
  readonly planKey: string;
  readonly filesRef: RefObject<HTMLDivElement | null>;
  readonly unavailableRef: RefObject<HTMLParagraphElement | null>;
  readonly retryRef: RefObject<HTMLButtonElement | null>;
  readonly findFailedReadTarget: () => HTMLElement | null;
}

/** The filter and the files it leaves. */
export interface FilesFilter {
  /** The filter as typed. */
  readonly query: string;
  /** The filter the files reflect, a render behind the typed one. */
  readonly shownQuery: string;
  readonly isFiltering: boolean;
  readonly tree: readonly FileTreeNode[];
  readonly files: readonly ChangedFile[];
  readonly totals: ChangedFilesTotals;
  readonly setQuery: (query: string) => void;
}

/** Which of the shown files are open. */
export interface OpenFiles {
  readonly openByPath: OpenByPath;
  readonly allOpen: boolean;
  readonly toggleFile: (path: string) => void;
  readonly toggleAll: () => void;
  /** Opens a file and leaves an open one as it is. */
  readonly openFile: (path: string) => void;
}

export interface FileJumpsInput {
  /** The shown files, in list order. */
  files: readonly ChangedFile[];
  barRef: RefObject<HTMLElement | null>;
  filesRef: RefObject<HTMLElement | null>;
  openFile: (path: string) => void;
}

/** Where the reader is in the list, and the moves that take them elsewhere in it. */
export interface FileJumps {
  readonly current: string | undefined;
  readonly showFile: (path: string) => void;
  /** Brings the list's top back under the track when the reader is past it. */
  readonly returnToListTop: () => void;
}

export interface DiffViewChoiceInput {
  search: DiffView | undefined;
  clearDiffParam: (() => void) | undefined;
  /** The file whose place on screen a switch holds. */
  current: string | undefined;
  /** The files are on the page: a switch with no diff to redraw is no switch. */
  listed: boolean;
}

/** The diff view the reader chose, as the list draws it and as the switch names it. */
export interface DiffViewChoice {
  /** The view the list draws. */
  readonly view: DiffView;
  /** The view a switch leads to. */
  readonly viewTarget: DiffView;
  /** The list has room for two sides: where the switch shows, ahead of the diff too. */
  readonly fitsTwoSides: boolean;
  /** The list is drawn and holds two sides: where the switch and its key work. */
  readonly canSwitchView: boolean;
  /** Switches the view. The button and the key call it only where `canSwitchView` is true. */
  readonly toggleView: () => void;
  /** The view the reader last switched to; absent until they switch. */
  readonly viewNotice: DiffView | undefined;
  /** Goes on a plain wrapper as wide as the list: two sides need room. */
  readonly listWidthRef: RefCallback<HTMLElement>;
}

/** The mark on files that replace the shapes drawn while their diff loaded. */
export interface Arrival {
  /** Set while the files ease in; absent on files the page mounted with. */
  readonly state: "arrived" | undefined;
  /** Drops the mark once the element carrying it has eased in. */
  readonly endArrival: (event: AnimationEvent<HTMLElement>) => void;
}

/** A PR's changed files as the wait page reads them: one state the rail and the list both draw. */
export interface FilesReading extends DiffViewChoice {
  readonly state: FilesReadState;
  /** Eases the rail and the list in where they replace their loading shapes. */
  readonly arrival: Arrival;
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
  /** The timeout notice's retry button. */
  readonly retryRef: RefObject<HTMLButtonElement | null>;
  /** What a failed read offers focus: its retry, else the note that it will not come. */
  readonly findFailedReadTarget: () => HTMLElement | null;
  /** What takes focus held in a list the read replaces: the filter that lands with the diff, else what a failed read offers. */
  readonly findListFocusTarget: () => HTMLElement | null;
  /** The rail's filter field, drawn above the mobile breakpoint. */
  readonly railFilterRef: RefObject<HTMLInputElement | null>;
  /** The list's filter field, drawn at the mobile breakpoint and under. */
  readonly listFilterRef: RefObject<HTMLInputElement | null>;
}
