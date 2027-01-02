import type { Brief } from "../model/types";
import { LARGE_CHUNK_CHANGED_LINES } from "../ui/components/BriefView/consts";
import { briefFixture } from "./fixtures";

/** `briefFixture` with its first chunk one changed line past the large-chunk limit, so a wide screen starts it closed behind its notice. */
export const largeFirstChunkBriefFixture: Brief = {
  ...briefFixture,
  chunks: briefFixture.chunks.map((chunk, index) =>
    index === 0
      ? { ...chunk, loc: { added: LARGE_CHUNK_CHANGED_LINES + 1, deleted: 0 } }
      : chunk,
  ),
};
