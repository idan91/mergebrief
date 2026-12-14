interface SourceBlock {
  start: number;
  text: string;
  fenced: boolean;
}

// Read one delimiter line at a time. A shorter run inside a longer fence
// belongs to the example, and an unfinished example runs to the end.
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)/gm;

export function splitFencedBlocks(text: string): SourceBlock[] {
  const blocks: SourceBlock[] = [];
  let start = 0;
  let fence: string | undefined;
  for (const match of text.matchAll(FENCE_LINE)) {
    const [line, delimiter, suffix] = match;
    if (delimiter === undefined) {
      continue;
    }
    if (fence === undefined) {
      if (delimiter.startsWith("`") && suffix?.includes("`")) {
        continue;
      }
      if (match.index > start) {
        blocks.push({
          start,
          text: text.slice(start, match.index),
          fenced: false,
        });
      }
      start = match.index;
      fence = delimiter;
      continue;
    }

    if (delimiter.startsWith(fence) && !suffix?.trim()) {
      const end = match.index + line.length;
      blocks.push({ start, text: text.slice(start, end), fenced: true });
      start = end;
      fence = undefined;
    }
  }
  if (start < text.length) {
    blocks.push({
      start,
      text: text.slice(start),
      fenced: fence !== undefined,
    });
  }
  return blocks;
}
