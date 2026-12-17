import { useRef } from "react";

import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { GroupView } from "../../../../model/utils/view-model";
import { StickyGroupDetails } from "./StickyGroupDetails";
import { usePinnedGroup } from "./usePinnedGroup";
import styles from "./StickyGroupTitle.module.scss";

export interface StickyGroupTitleProps {
  groups: readonly GroupView[];
  jumpToGroupHeading: (groupId: string) => void;
}

export function StickyGroupTitle({
  groups,
  jumpToGroupHeading,
}: StickyGroupTitleProps) {
  const phone = useMobileViewport();
  const frame = useRef<HTMLDivElement>(null);
  const group = usePinnedGroup(frame, groups, phone);
  const pinned = group ? "" : undefined;
  if (!phone) {
    return null;
  }

  return (
    <div className={styles["frame"]} ref={frame} data-pinned={pinned}>
      {group && (
        <StickyGroupDetails
          key={group.id}
          group={group}
          total={groups.length}
          jumpToGroupHeading={jumpToGroupHeading}
        />
      )}
    </div>
  );
}
