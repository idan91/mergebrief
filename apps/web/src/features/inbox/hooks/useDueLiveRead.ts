import type { UseSuspenseQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";

import { InboxStates, type InboxState } from "../types";

/**
 * Reads the list once more as soon as an answer that came ahead of its live read
 * is on screen. Keyed on that answer, so a failed read is not repeated and
 * the page keeps the stored rows.
 */
export function useDueLiveRead({
  data,
  refetch,
}: Pick<UseSuspenseQueryResult<InboxState>, "data" | "refetch">): void {
  useEffect(() => {
    if (data.kind === InboxStates.READY && data.page.liveReadDue === true) {
      void refetch({ cancelRefetch: false });
    }
  }, [data, refetch]);
}
