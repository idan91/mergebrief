import type { FileStatus } from "brief-core/chunk-layout";
import type { ValueOf } from "types/utils";

import type { DiffLine } from "@web/utils/diffTokens/types";

/** One file the PR diff touches, with its parsed rows and line counts. */
export interface ChangedFile {
  readonly path: string;
  /** The folder part of `path`, empty for a file at the repo root. */
  readonly folder: string;
  readonly name: string;
  readonly rows: DiffLine[];
  readonly added: number;
  readonly removed: number;
  readonly status: FileStatus | undefined;
}

export interface ChangedFilesTotals {
  readonly files: number;
  readonly added: number;
  readonly removed: number;
}

export const FileTreeNodeKinds = {
  FOLDER: "folder",
  FILE: "file",
} as const;
/** @public */
export type FileTreeNodeKind = ValueOf<typeof FileTreeNodeKinds>;

export interface FileTreeFolder {
  readonly kind: typeof FileTreeNodeKinds.FOLDER;
  /** A chain of folders that each hold only the next reads as one row: `ui/components/BriefView`. */
  readonly label: string;
  /** The folder's path below the shared root. */
  readonly path: string;
  readonly children: readonly FileTreeNode[];
  readonly fileCount: number;
}

export interface FileTreeFile {
  readonly kind: typeof FileTreeNodeKinds.FILE;
  readonly file: ChangedFile;
  /** The folders a lone file sits in, folded into its own row with a trailing slash: `Kbd/`. */
  readonly prefix: string;
}

export type FileTreeNode = FileTreeFolder | FileTreeFile;
