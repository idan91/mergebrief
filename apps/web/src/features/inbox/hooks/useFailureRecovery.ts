import { useState } from "react";

import { InboxStates, type InboxState } from "../types";

/**
 * Whether the Inbox state on screen took a failed one's place. It holds for
 * that one answer and no longer: the next answer follows a ready state, so a
 * list that first appears then, on an empty Inbox's first rows, is no recovery.
 */
export function useFailureRecovery(state: Pick<InboxState, "kind">): boolean {
  const [shown, setShown] = useState(state);
  const [recovered, setRecovered] = useState(false);
  if (shown !== state) {
    const tookFailuresPlace =
      shown.kind === InboxStates.FAILED && state.kind === InboxStates.READY;
    setShown(state);
    setRecovered(tookFailuresPlace);
  }
  return recovered;
}
