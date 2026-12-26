import type { CombinedResult } from "contract";

import type { Brief } from "@web/features/brief/model";
import { useSavedItemsAccess } from "../../session/plans/provider";
import { SavedList } from "./SavedList";

export interface SavedItemsProps {
  groups: Brief["changeGroups"];
  /** The explanation on screen, whose outcomes lend their titles to the rows. */
  displayedResult: CombinedResult | undefined;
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
