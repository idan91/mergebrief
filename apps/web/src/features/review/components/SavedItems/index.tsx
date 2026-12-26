import type { ExplanationResult } from "contract";

import { useSavedItemsAccess } from "../../session/saved-items/provider";
import { SavedList } from "./SavedList";
import type { SavedGroup } from "./types";

export interface SavedItemsProps {
  groups: readonly SavedGroup[];
  /** The explanation on screen, whose outcomes lend their titles to the rows. */
  displayedResult: ExplanationResult | undefined;
  jumpToGroup: (id: string) => void;
}

/** The header's bookmark and the list it opens. Absent while nothing is saved. */
export function SavedItems({
  groups,
  displayedResult,
  jumpToGroup,
}: SavedItemsProps) {
  const access = useSavedItemsAccess();
  if (access === undefined) {
    return null;
  }
  return (
    <SavedList
      displayedResult={displayedResult}
      groups={groups}
      jumpToGroup={jumpToGroup}
      readOnly={access.readOnly}
      revisionPending={access.revisionPending}
      scope={access.scope}
    />
  );
}
