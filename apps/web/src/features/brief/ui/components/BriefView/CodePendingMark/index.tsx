import { useStore } from "zustand";

import type { BriefViewStore } from "../store";

export interface CodePendingMarkProps {
  viewStore: BriefViewStore;
}

/**
 * Present while the chunks are the server's open ones and the viewport is
 * not read yet: a phone's stylesheet hides their code for as long as it is.
 * A leaf, so the viewport's first read re-renders no more than it and the
 * phone's pending cards on a wide screen.
 */
export function CodePendingMark({ viewStore }: CodePendingMarkProps) {
  const pending = useStore(viewStore, (state) => state.codePending);

  return pending ? <span hidden data-code-pending="" /> : null;
}
