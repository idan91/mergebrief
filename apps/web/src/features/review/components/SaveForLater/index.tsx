import type { SavedItemTarget } from "types/reviews";

import { useSavedItemsAccess } from "../../session/saved-items/provider";
import { SaveControl } from "./SaveControl";

export interface SaveForLaterProps {
  target: SavedItemTarget;
  /** Set, the button is the icon alone and this change's title names it. */
  title?: string | undefined;
  /** The change's heading, which describes a button that shows words. */
  headingId?: string | undefined;
  className?: string | undefined;
}

/**
 * The bookmark on one change: the first press saves it and offers a note, a
 * press on a saved one opens the same panel. Absent where nothing can be saved.
 */
export function SaveForLater({
  target,
  title,
  headingId,
  className,
}: SaveForLaterProps) {
  const access = useSavedItemsAccess();
  if (access === undefined) {
    return null;
  }
  return (
    <SaveControl
      className={className}
      headingId={headingId}
      readOnly={access.readOnly}
      scope={access.scope}
      target={target}
      title={title}
    />
  );
}
