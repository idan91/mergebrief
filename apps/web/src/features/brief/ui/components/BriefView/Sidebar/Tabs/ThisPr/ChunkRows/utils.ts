const CUT_FOLDERS_MARK = "…/";

export interface ChunkRowPath {
  /** Absent for a file at the repository root. */
  folder?: string;
  fileName: string;
}

/** Keeps the parent folder so two same-named files in one group stay apart. */
export function deriveChunkRowPath(path: string): ChunkRowPath {
  const segments = path.split("/");
  const fileName = segments.pop() ?? path;
  const parent = segments.pop();
  if (parent === undefined) {
    return { fileName };
  }

  const cutMark = segments.length > 0 ? CUT_FOLDERS_MARK : "";
  return { folder: `${cutMark}${parent}/`, fileName };
}
