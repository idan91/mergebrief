import { MediaKinds } from "brief-core/media";

import type { ImageStripEntry, StripEntry } from "../Masthead/MediaStrip/types";

/** The description's image a stored key names; absent once the description no longer shows it. */
export function findImage(
  entries: readonly StripEntry[],
  key: string | undefined,
): ImageStripEntry | undefined {
  return entries
    .filter((entry) => entry.kind === MediaKinds.IMAGE)
    .find((entry) => entry.key === key);
}
