import { useLayoutEffect, useRef } from "react";

import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { GroupView } from "../../../../model/utils/view-model";
import { PINNED_GROUP_HEIGHT_VAR, PINNED_GROUP_SIZE_VAR } from "../utils";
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
  const pinned = phone && group !== undefined;

  // useStuckAttributes refreshes chunk offsets when the root inline style changes.
  useLayoutEffect(() => {
    if (!pinned) {
      return;
    }
    const root = document.documentElement.style;
    root.setProperty(PINNED_GROUP_HEIGHT_VAR, `var(${PINNED_GROUP_SIZE_VAR})`);
    return () => {
      root.removeProperty(PINNED_GROUP_HEIGHT_VAR);
    };
  }, [pinned]);

  if (!phone) {
    return null;
  }

  return (
    <div className={styles["frame"]} ref={frame}>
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
