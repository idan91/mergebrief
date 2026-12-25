import { Concerns, FLOOR_ATTRIBUTES, type Chunk } from "../../types";
import type { ShortenedPatch } from "./types";

interface FileChunk extends Pick<Chunk, "file" | "concern" | "loc"> {
  /** A repository's own attribute names count as no floor. */
  readonly riskSurface: readonly string[];
}

const FLOOR: ReadonlySet<string> = new Set(FLOOR_ATTRIBUTES);

function isShortenable({ concern, riskSurface }: FileChunk): boolean {
  const flagged = riskSurface.some((attribute) => FLOOR.has(attribute));
  return concern === Concerns.GENERATED && !flagged;
}

/**
 * The files the brief calls generated in every chunk. That word is a model's,
 * so one chunk of anything else, or one floor risk attribute, keeps the file whole.
 */
export function listShortenedFiles(
  chunks: readonly FileChunk[],
): readonly ShortenedPatch[] {
  const whole = new Set(
    chunks.filter((chunk) => !isShortenable(chunk)).map(({ file }) => file),
  );
  const files = new Map<string, ShortenedPatch>();
  for (const { file, loc } of chunks) {
    if (whole.has(file)) {
      continue;
    }
    const { added, removed } = files.get(file) ?? { added: 0, removed: 0 };
    files.set(file, {
      path: file,
      added: added + loc.added,
      removed: removed + loc.deleted,
    });
  }
  return [...files.values()];
}
