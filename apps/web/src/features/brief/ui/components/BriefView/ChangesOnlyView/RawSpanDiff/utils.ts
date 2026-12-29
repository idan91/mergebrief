import type { LineOnSide } from "@web/components/DiffRows/types";
import type { DigestThreadRow } from "@web/features/conversation/utils";
import type { DiffLine } from "@web/utils/diffTokens/types";
import { DiffLineKinds, DiffSides } from "types";

import type { BriefChunk } from "../../../../../model/types";
import { showsThreadOnGuestRow } from "../../DiffTable/utils";
import type { ClosedFileLine } from "./types";

const NO_THREADS: readonly DigestThreadRow[] = [];

function readLineOnSide(row: DiffLine): LineOnSide | undefined {
  const side = row.kind === DiffLineKinds.DEL ? DiffSides.OLD : DiffSides.NEW;
  const line = side === DiffSides.OLD ? row.oldLine : row.newLine;
  return line === undefined ? undefined : { side, line };
}

/**
 * What a reader can search for in a file's table: each line, then the author
 * and summary of the threads that sit under it.
 */
export function listClosedFileLines(
  chunk: BriefChunk,
  threads: readonly DigestThreadRow[] = NO_THREADS,
): ClosedFileLine[] {
  const lines: ClosedFileLine[] = [];
  for (const row of chunk.diff ?? []) {
    lines.push({ text: row.content, lineOnSide: readLineOnSide(row) });
    for (const thread of threads) {
      if (showsThreadOnGuestRow(thread, row)) {
        const login = thread.thread.comments[0]?.author.login ?? "";
        lines.push({
          text: `@${login} ${thread.digestLine ?? ""}`,
          lineOnSide: undefined,
        });
      }
    }
  }

  return lines;
}

/** Every line ends in a break, the last too, so each has a box to measure. */
export function joinClosedFileLines(lines: readonly ClosedFileLine[]): string {
  return lines.map(({ text }) => `${text}\n`).join("");
}
