import type { ReceiptLine } from "../../../../utils/receipt";

export interface KeyedReceiptLine {
  key: string;
  line: ReceiptLine;
}

function readLineIdentity(line: ReceiptLine): string {
  return typeof line === "string" ? `text:${line}` : `file:${line.file}`;
}

/**
 * Each line beside a key unique within the receipt. The key is the line's
 * own content, and a repeated line takes an occurrence suffix.
 */
export function keyReceiptLines(
  lines: readonly ReceiptLine[],
): KeyedReceiptLine[] {
  const seen = new Map<string, number>();

  return lines.map((line) => {
    const identity = readLineIdentity(line);
    const count = seen.get(identity) ?? 0;
    seen.set(identity, count + 1);

    return { key: `${identity}#${String(count)}`, line };
  });
}
