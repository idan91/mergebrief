import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import { resolveGroupName } from "../../../../model/utils/resolve-group-name";
import type { GroupView } from "../../../../model/utils/view-model";
import { GroupPosition } from "../GroupPosition";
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
  const { t } = useTranslation();
  const phone = useMobileViewport();
  const frame = useRef<HTMLDivElement>(null);
  const group = usePinnedGroup(frame, groups, phone);
  if (!phone) {
    return null;
  }

  const title = group ? resolveGroupName(t, group) : "";
  const label =
    group &&
    t("brief.jumpToGroupTitled", {
      groupId: group.index + 1,
      title,
    });

  return (
    <div className={styles["frame"]} ref={frame}>
      {group && (
        <RowButton
          variant={RowButtonVariants.ITEM}
          className={styles["row"]}
          aria-label={label}
          data-testid="sticky-group-title"
          onClick={() => jumpToGroupHeading(group.id)}
        >
          <span className={styles["title"]}>{title}</span>
          <GroupPosition group={group} total={groups.length} />
        </RowButton>
      )}
    </div>
  );
}
