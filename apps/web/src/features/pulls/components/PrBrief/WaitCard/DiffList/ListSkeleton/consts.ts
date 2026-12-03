function nameLines(count: number): readonly string[] {
  return Array.from({ length: count }, (_, line) => `line-${String(line)}`);
}

/** The files a loading list draws, each open on a few lines. */
export const LIST_SKELETON_FILES = [
  { id: "file-1", size: "long", lines: nameLines(6) },
  { id: "file-2", size: "mid", lines: nameLines(10) },
  { id: "file-3", size: "short", lines: nameLines(3) },
] as const;
