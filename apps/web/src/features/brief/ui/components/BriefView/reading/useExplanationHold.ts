import { useCallback, useState } from "react";

import type { ChunkWindowRegistry } from "./chunk-windows";
import { useHeldCardPosition } from "./useHeldCardPosition";

/**
 * Keeps the reader's place while an explanation is on its way. It lands in two
 * commits: the explanation first, then the Overview's move into its row.
 */
export function useExplanationHold(windows: ChunkWindowRegistry | undefined) {
  const [waiting, setWaiting] = useState(false);
  const keepPlace = useHeldCardPosition(waiting, windows);

  return useCallback(
    (next: boolean) => {
      if (!next) {
        keepPlace();
      }
      setWaiting(next);
    },
    [keepPlace],
  );
}
