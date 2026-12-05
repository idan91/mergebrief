/** The widths a file's lines cycle through, as shares of the code's room. */
const LINE_WIDTHS = ["38%", "56%", "24%", "47%"] as const;

interface SkeletonLine {
  id: string;
  width: (typeof LINE_WIDTHS)[number];
}

function buildLines(count: number): readonly SkeletonLine[] {
  return Array.from({ length: count }, (_, line) => ({
    id: `line-${String(line)}`,
    width: LINE_WIDTHS[line % LINE_WIDTHS.length] ?? LINE_WIDTHS[0],
  }));
}

/** The toolbar's count and the root's name, as wide as the text they stand for. */
export const COUNT_WIDTH = "4rem";
export const ROOT_WIDTH = "7.5rem";

/** The files a loading list draws, each open on a few lines. */
export const LIST_SKELETON_FILES = [
  { id: "file-1", width: "48%", lines: buildLines(6) },
  { id: "file-2", width: "34%", lines: buildLines(10) },
  { id: "file-3", width: "22%", lines: buildLines(3) },
] as const;
