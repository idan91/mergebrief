import { useEffect, useRef } from "react";
import clsx from "clsx";

import type { FileTreeNode } from "../changed-files/types";
import { TreeBranch } from "./TreeBranch";
import { measureRevealShift } from "./utils";
import styles from "./FileTree.module.scss";

export interface FileTreeProps {
  nodes: readonly FileTreeNode[];
  /** The file the reader is on: its row carries aria-current. */
  current: string | undefined;
  /** Folder paths whose rows are closed; the parent owns them. */
  closedFolders: ReadonlySet<string>;
  onToggleFolder: (path: string) => void;
  onPickFile: (path: string) => void;
  /** Told when a later diff takes a row off the page while it holds focus. */
  onReleaseFocus: () => void;
  /** Sizes and insets the tree's scroller in its host. */
  className?: string | undefined;
}

const CURRENT_ROW = '[aria-current="true"]';

export function FileTree({
  nodes,
  current,
  closedFolders,
  onToggleFolder,
  onPickFile,
  onReleaseFocus,
  className,
}: FileTreeProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Keyed on the current file alone: a row that mounts because its folder
  // reopened is the reader's own move, and must not scroll the tree.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const row = scroller?.querySelector(CURRENT_ROW) ?? null;
    if (scroller === null || row === null) {
      return;
    }
    scroller.scrollTop += measureRevealShift(
      row.getBoundingClientRect(),
      scroller.getBoundingClientRect(),
    );
  }, [current]);

  return (
    <div
      className={clsx(styles["scroller"], className)}
      data-testid="file-tree"
      ref={scrollerRef}
    >
      <TreeBranch
        closedFolders={closedFolders}
        current={current}
        depth={0}
        nodes={nodes}
        onPickFile={onPickFile}
        onReleaseFocus={onReleaseFocus}
        onToggleFolder={onToggleFolder}
      />
    </div>
  );
}
