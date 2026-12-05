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
  onReleaseFocus: () => void;
}

/** One level of the tree: its folders and files, each open folder holding the next level. */
export function TreeBranch({
  nodes,
  depth,
  current,
  closedFolders,
  onToggleFolder,
  onPickFile,
  onReleaseFocus,
}: TreeBranchProps) {
  const childDepth = depth + 1;

  return (
    <ul className={treeStyles["list"]}>
      {nodes.map((node) => {
        if (node.kind === FileTreeNodeKinds.FILE) {
          const isCurrent = node.file.path === current;
          return (
            <TreeFile
              depth={depth}
              file={node.file}
              isCurrent={isCurrent}
              key={`file:${node.file.path}`}
              onPick={onPickFile}
              onReleaseFocus={onReleaseFocus}
              prefix={node.prefix}
            />
          );
        }

        const open = !closedFolders.has(node.path);
        return (
          <TreeFolder
            depth={depth}
            folder={node}
            key={`folder:${node.path}`}
            onReleaseFocus={onReleaseFocus}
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
                onReleaseFocus={onReleaseFocus}
                onToggleFolder={onToggleFolder}
              />
            ) : null}
          </TreeFolder>
        );
      })}
    </ul>
  );
}
