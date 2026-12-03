import type { RefObject } from "react";

import {
  FileTreeNodeKinds,
  type FileTreeNode,
} from "../../changed-files/types";
import { TreeFile } from "../TreeFile";
import { TreeFolder } from "../TreeFolder";
import treeStyles from "../FileTree.module.scss";

export interface TreeBranchProps {
  nodes: readonly FileTreeNode[];
  /** How many folders the branch sits inside, zero at the top level. */
  depth: number;
  current: string | undefined;
  closedFolders: ReadonlySet<string>;
  onToggleFolder: (path: string) => void;
  onPickFile: (path: string) => void;
  /** The tree's own scroller, which a row that becomes current scrolls. */
  scrollerRef: RefObject<HTMLElement | null>;
}

/** One level of the tree: its folders and files, each open folder holding the next level. */
export function TreeBranch({
  nodes,
  depth,
  current,
  closedFolders,
  onToggleFolder,
  onPickFile,
  scrollerRef,
}: TreeBranchProps) {
  const childDepth = depth + 1;

  return (
    <ul className={treeStyles["list"]}>
      {nodes.map((node) => {
        if (node.kind === FileTreeNodeKinds.FILE) {
          return (
            <TreeFile
              depth={depth}
              file={node.file}
              isCurrent={node.file.path === current}
              key={node.file.path}
              onPick={onPickFile}
              prefix={node.prefix}
              scrollerRef={scrollerRef}
            />
          );
        }

        const open = !closedFolders.has(node.path);
        return (
          <TreeFolder
            depth={depth}
            folder={node}
            key={node.path}
            onToggle={onToggleFolder}
            open={open}
          >
            {open ? (
              <TreeBranch
                closedFolders={closedFolders}
                current={current}
                depth={childDepth}
                nodes={node.children}
                onPickFile={onPickFile}
                onToggleFolder={onToggleFolder}
                scrollerRef={scrollerRef}
              />
            ) : null}
          </TreeFolder>
        );
      })}
    </ul>
  );
}
