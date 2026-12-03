import { useDeferredValue, useMemo, useState } from "react";

import { sumChangedFiles } from "../changed-files";
import { filterFileTree, flattenFileTree } from "../changed-files/tree";
import type { FileTreeNode } from "../changed-files/types";
import type { FilesFilter } from "./types";

/** The reader's filter over a PR's file tree, and the files it leaves. */
export function useFilesFilter(allTree: readonly FileTreeNode[]): FilesFilter {
  const [query, setQuery] = useState("");
  // A filter that widens mounts every table it brings back, 155 ms for 4,450
  // rows on a desktop: the field takes the keystroke first and the files follow.
  const deferredQuery = useDeferredValue(query);
  const shownQuery = deferredQuery.trim();
  const tree = useMemo(
    () => filterFileTree(allTree, deferredQuery),
    [allTree, deferredQuery],
  );
  const files = useMemo(() => flattenFileTree(tree), [tree]);
  const totals = useMemo(() => sumChangedFiles(files), [files]);

  return {
    query,
    shownQuery,
    isFiltering: shownQuery !== "",
    tree,
    files,
    totals,
    setQuery,
  };
}
