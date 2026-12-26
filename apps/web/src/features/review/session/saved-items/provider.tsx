import { createContext, useContext, useMemo, type ReactNode } from "react";

import { useViewerId } from "@web/features/account";
import { useReviewSession } from "../provider";
import type { SessionWriteTarget } from "../writes";
import type { SavedItemsAccess } from "./types";

const SavedItemsContext = createContext<SavedItemsAccess | undefined>(
  undefined,
);

export interface SavedItemsProviderProps {
  /** Absent where the brief has no session on the server. */
  target: SessionWriteTarget | undefined;
  readOnly: boolean;
  /** The screen is moving to another revision, whose items are not these. */
  revisionPending: boolean;
  children: ReactNode;
}

/** Whose saved items this brief shows, and whether they can change right now. */
export function SavedItemsProvider({
  target,
  readOnly,
  revisionPending,
  children,
}: SavedItemsProviderProps) {
  const viewerId = useViewerId();
  const frozen = useReviewSession((state) => state.frozen);
  const locked = readOnly || frozen || revisionPending;
  const access = useMemo(
    () =>
      target === undefined || viewerId === undefined
        ? undefined
        : {
            scope: { ...target, viewerId },
            readOnly: locked,
            revisionPending,
          },
    [target, viewerId, locked, revisionPending],
  );

  return (
    <SavedItemsContext.Provider value={access}>
      {children}
    </SavedItemsContext.Provider>
  );
}

/** Undefined where nothing can be saved: signed out, or a brief with no session. */
export function useSavedItemsAccess(): SavedItemsAccess | undefined {
  return useContext(SavedItemsContext);
}
