import { useRef } from "react";

import type { FileTreeNode } from "../changed-files/types";
import { TreeBranch } from "./TreeBranch";
import styles from "./FileTree.module.scss";

export interface FileTreeProps {
  nodes: readonly FileTreeNode[];
  /** The file the reader is on: its row carries aria-current. */
  current: string | undefined;
  /** Folder paths whose rows are closed; the parent owns them. */
  closedFolders: ReadonlySet<string>;
  onToggleFolder: (path: string) => void;
  onPickFile: (path: string) => void;
}

/**
 * A pull request's changed files as folders: a folder closes, a file is
 * picked. The tree scrolls inside the height it is given and keeps the
 * current file's row in view there.
 */
export function FileTree({
  nodes,
  current,
  closedFolders,
  onToggleFolder,
  onPickFile,
}: FileTreeProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  return (
    <div
      className={styles["scroller"]}
      data-testid="file-tree"
      ref={scrollerRef}
    >
      <TreeBranch
        closedFolders={closedFolders}
        current={current}
        depth={0}
        nodes={nodes}
        onPickFile={onPickFile}
        onToggleFolder={onToggleFolder}
        scrollerRef={scrollerRef}
      />
    </div>
  );
}
