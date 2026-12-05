interface FileDiffLines {
  readonly added?: number;
  readonly removed?: number;
}

function makeLines(mark: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${mark}${String(index)}`);
}

/** A modified file's patch: one hunk with one context row, then its removals and additions. */
export function makeFileDiff(
  path: string,
  { added = 0, removed = 0 }: FileDiffLines = {},
): string {
  const fileHeader = ["diff", "--git", `a/${path}`, `b/${path}`].join(" ");
  const hunkHeader = `@@ -1,${String(removed + 1)} +1,${String(added + 1)} @@`;
  return [
    fileHeader,
    `--- a/${path}`,
    `+++ b/${path}`,
    hunkHeader,
    " context",
    ...makeLines("-", removed),
    ...makeLines("+", added),
  ].join("\n");
}

/** A PR diff touching each path with one added line. */
export function makeDiff(paths: readonly string[]): string {
  return paths.map((path) => makeFileDiff(path, { added: 1 })).join("\n");
}
