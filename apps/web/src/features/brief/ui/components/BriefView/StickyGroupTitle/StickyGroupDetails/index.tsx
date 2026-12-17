import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconRotations } from "@web/components/Icon/types";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import { resolveGroupName } from "../../../../../model/utils/resolve-group-name";
import type { GroupView } from "../../../../../model/utils/view-model";
import { resolveGroupSummary } from "../../GroupFacts/utils";
import { GroupPosition } from "../../GroupPosition";
import { usePinnedHeight } from "./usePinnedHeight";
import styles from "./StickyGroupDetails.module.scss";

export interface StickyGroupDetailsProps {
  group: GroupView;
  total: number;
  jumpToGroupHeading: (groupId: string) => void;
}

export function StickyGroupDetails({
  group,
  total,
  jumpToGroupHeading,
}: StickyGroupDetailsProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const summaryId = useId();
  usePinnedHeight(panel);

  const title = resolveGroupName(t, group);
  const summary = resolveGroupSummary(t, group);
  const jumpLabel = t("brief.jumpToGroupTitled", {
    groupId: group.index + 1,
    title,
  });
  const detailsLabel = t("brief.focusPanel.detailsLabel");
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;
  const controlledId = expanded ? summaryId : undefined;
  const expandedAttr = expanded ? "" : undefined;
  const jump = () => {
    setExpanded(false);
    jumpToGroupHeading(group.id);
  };
  const handleKey = (event: KeyboardEvent) => {
    if (expanded && event.key === "Escape") {
      event.stopPropagation();
      setExpanded(false);
      toggle.current?.focus({ preventScroll: true });
    }
  };

  return (
    <div
      className={styles["panel"]}
      role="group"
      aria-label={title}
      ref={panel}
      data-expanded={expandedAttr}
    >
      <div className={styles["controls"]}>
        <RowButton
          variant={RowButtonVariants.ITEM}
          className={styles["row"]}
          aria-label={jumpLabel}
          data-testid="sticky-group-title"
          onKeyDown={handleKey}
          onClick={jump}
        >
          <span className={styles["title"]}>{title}</span>
          <GroupPosition group={group} total={total} />
        </RowButton>
        <IconButton
          className={styles["toggle"]}
          label={detailsLabel}
          size={IconButtonSizes.LG}
          aria-expanded={expanded}
          aria-controls={controlledId}
          ref={toggle}
          onKeyDown={handleKey}
          onClick={() => setExpanded(!expanded)}
        >
          <Icon name={IconNames.CARET_DOWN} rotation={rotation} />
        </IconButton>
      </div>
      {expanded && (
        <p className={styles["summary"]} id={summaryId}>
          <InlineCodeText text={summary} />
        </p>
      )}
    </div>
  );
}
