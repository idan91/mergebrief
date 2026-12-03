import {
  FileTreeNodeKinds,
  type ChangedFile,
  type FileTreeFile,
  type FileTreeFolder,
  type FileTreeNode,
} from "./types";

function splitFolder(folder: string): string[] {
  return folder === "" ? [] : folder.split("/");
}

function countSharedSegments(
  first: readonly string[],
  other: readonly string[],
  limit: number,
): number {
  let shared = 0;
  while (shared < limit && other[shared] === first[shared]) {
    shared += 1;
  }
  return shared;
}

/** The deepest folder every file sits under, empty when they share none. */
export function readSharedRoot(files: readonly ChangedFile[]): string {
  const [first, ...rest] = files.map((file) => splitFolder(file.folder));
  if (first === undefined) {
    return "";
  }

  let shared = first.length;
  for (const segments of rest) {
    shared = countSharedSegments(first, segments, shared);
  }
  return first.slice(0, shared).join("/");
}

interface FolderTally {
  readonly folders: Map<string, FolderTally>;
  readonly files: ChangedFile[];
  fileCount: number;
}

function makeFolderTally(): FolderTally {
  return { folders: new Map(), files: [], fileCount: 0 };
}

function readChildTally(parent: FolderTally, segment: string): FolderTally {
  const known = parent.folders.get(segment);
  if (known !== undefined) {
    return known;
  }
  const child = makeFolderTally();
  parent.folders.set(segment, child);
  return child;
}

function tallyFolders(
  files: readonly ChangedFile[],
  rootDepth: number,
): FolderTally {
  const root = makeFolderTally();
  for (const file of files) {
    let tally = root;
    tally.fileCount += 1;
    for (const segment of splitFolder(file.folder).slice(rootDepth)) {
      tally = readChildTally(tally, segment);
      tally.fileCount += 1;
    }
    tally.files.push(file);
  }
  return root;
}

/** The one subfolder of a folder that holds nothing else, the link a chain folds through. */
function readOnlySubfolder(
  tally: FolderTally,
): [string, FolderTally] | undefined {
  if (tally.files.length > 0 || tally.folders.size !== 1) {
    return undefined;
  }
  return [...tally.folders][0];
}

/** A folder holding one file and nothing else reads as that file, its folders in front. */
function foldLoneFile(folder: FileTreeFolder): FileTreeNode {
  const [only, ...rest] = folder.children;
  if (only === undefined || rest.length > 0) {
    return folder;
  }
  if (only.kind !== FileTreeNodeKinds.FILE) {
    return folder;
  }
  return { ...only, prefix: `${folder.label}/${only.prefix}` };
}

function shapeTreeFolder(
  tally: FolderTally,
  label: readonly string[],
  path: readonly string[],
): FileTreeFolder {
  const chainLink = readOnlySubfolder(tally);
  if (chainLink !== undefined) {
    const [segment, child] = chainLink;
    return shapeTreeFolder(child, [...label, segment], [...path, segment]);
  }
  return {
    kind: FileTreeNodeKinds.FOLDER,
    label: label.join("/"),
    path: path.join("/"),
    children: shapeTreeNodes(tally, path),
    fileCount: tally.fileCount,
  };
}

/** Folders by name, then folders folded into a lone file, then the folder's own files by name. */
function shapeTreeNodes(
  tally: FolderTally,
  path: readonly string[],
): FileTreeNode[] {
  const nested = [...tally.folders]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([segment, child]) =>
      foldLoneFile(shapeTreeFolder(child, [segment], [...path, segment])),
    );
  const folders = nested.filter(
    (node) => node.kind === FileTreeNodeKinds.FOLDER,
  );
  const folded = nested.filter((node) => node.kind === FileTreeNodeKinds.FILE);
  const files = tally.files
    .toSorted((left, right) => left.name.localeCompare(right.name))
    .map(
      (file): FileTreeFile => ({
        kind: FileTreeNodeKinds.FILE,
        file,
        prefix: "",
      }),
    );

  return [...folders, ...folded, ...files];
}

/** The folders below `root` as rows, each single-child folder chain folded into one. */
export function buildFileTree(
  files: readonly ChangedFile[],
  root: string,
): FileTreeNode[] {
  const rootDepth = splitFolder(root).length;
  return shapeTreeNodes(tallyFolders(files, rootDepth), []);
}

/** A tree's files in the order its rows list them, which is the order the diff list renders. */
export function flattenFileTree(nodes: readonly FileTreeNode[]): ChangedFile[] {
  return nodes.flatMap((node) => {
    if (node.kind === FileTreeNodeKinds.FILE) {
      return [node.file];
    }
    return flattenFileTree(node.children);
  });
}

/** One level deep: each folder already counts what sits under it. */
function countFiles(nodes: readonly FileTreeNode[]): number {
  return nodes.reduce((sum, node) => {
    const held = node.kind === FileTreeNodeKinds.FILE ? 1 : node.fileCount;
    return sum + held;
  }, 0);
}

function pruneFileTree(
  nodes: readonly FileTreeNode[],
  needle: string,
): FileTreeNode[] {
  return nodes.flatMap((node): FileTreeNode[] => {
    if (node.kind === FileTreeNodeKinds.FILE) {
      const matches = node.file.path.toLowerCase().includes(needle);
      return matches ? [node] : [];
    }
    const children = pruneFileTree(node.children, needle);
    if (children.length === 0) {
      return [];
    }
    return [{ ...node, children, fileCount: countFiles(children) }];
  });
}

/**
 * The tree a path filter leaves: matching files, under only the folders that
 * still hold one, each counting what it kept. A blank query returns `nodes`
 * itself, so a caller memoizing on it keeps its reference.
 */
export function filterFileTree(
  nodes: readonly FileTreeNode[],
  query: string,
): readonly FileTreeNode[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return nodes;
  }
  return pruneFileTree(nodes, needle);
}
