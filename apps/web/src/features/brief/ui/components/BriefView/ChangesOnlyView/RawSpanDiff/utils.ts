import type { DigestThreadRow } from "@web/features/conversation/utils";

import type { BriefChunk } from "../../../../../model/types";
import { showsThreadOnGuestRow } from "../../DiffTable/utils";

const NO_THREADS: readonly DigestThreadRow[] = [];

/**
 * What a reader can search for in a file's table, as plain text: each line,
 * then the author and summary of the threads that sit under it.
 */
export function joinSearchableText(
  chunk: BriefChunk,
  threads: readonly DigestThreadRow[] = NO_THREADS,
): string {
  const lines: string[] = [];
  for (const line of chunk.diff ?? []) {
    lines.push(line.content);
    for (const row of threads) {
      if (showsThreadOnGuestRow(row, line)) {
        const login = row.thread.comments[0]?.author.login ?? "";
        lines.push(`@${login} ${row.digestLine ?? ""}`);
      }
    }
  }

  return lines.join("\n");
}
