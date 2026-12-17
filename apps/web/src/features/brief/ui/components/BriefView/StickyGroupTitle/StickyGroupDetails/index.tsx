import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconRotations } from "@web/components/Icon/types";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { resolveGroupName } from "../../../../../model/utils/resolve-group-name";
import type { GroupView } from "../../../../../model/utils/view-model";
import { resolveGroupSummary } from "../../GroupFacts/utils";
import { GroupPosition } from "../../GroupPosition";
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
  useEffect(() => {
    if (!expanded) {
      return;
    }
    const closeOutside = (event: Event) => {
      const inside =
        event.target instanceof Node && panel.current?.contains(event.target);
      if (!inside) {
        setExpanded(false);
      }
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [expanded]);

  const title = resolveGroupName(t, group);
  const summary = resolveGroupSummary(t, group);
  const jumpLabel = t("brief.jumpToGroupTitled", {
    groupId: group.id,
    title,
  });
  const detailsLabel = t("brief.group.detailsLabel");
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;
  const controlledId = expanded ? summaryId : undefined;
  const expandedAttr = expanded ? "" : undefined;
  const jump = () => {
    setExpanded(false);
    jumpToGroupHeading(group.id);
  };
  const handleKey = (event: KeyboardEvent) => {
    const dismiss = expanded && event.key === "Escape";
    if (dismiss) {
      event.stopPropagation();
      setExpanded(false);
      toggle.current?.focus({ preventScroll: true });
    }
  };

  return (
    <div
      className={styles["panel"]}
      role="group"
      onKeyDownCapture={handleKey}
      aria-label={title}
      ref={panel}
      data-expanded={expandedAttr}
    >
      <div className={styles["controls"]}>
        {/* oxlint-disable-next-line house/no-raw-button -- the title itself scrolls when expanded and shares the pinned row with a separate disclosure */}
        <button
          type="button"
          className={styles["row"]}
          aria-label={jumpLabel}
          data-testid="sticky-group-title"
          onClick={jump}
        >
          <span className={styles["title"]}>{title}</span>
          <GroupPosition group={group} total={total} />
        </button>
        <IconButton
          className={styles["toggle"]}
          label={detailsLabel}
          size={IconButtonSizes.LG}
          aria-expanded={expanded}
          aria-controls={controlledId}
          ref={toggle}
          onClick={() => setExpanded(!expanded)}
        >
          <Icon name={IconNames.CARET_DOWN} rotation={rotation} />
        </IconButton>
      </div>
      {expanded && (
        <div
          role="region"
          aria-label={detailsLabel}
          tabIndex={0}
          className={styles["summary"]}
          id={summaryId}
        >
          <InlineCodeText text={summary} />
        </div>
      )}
    </div>
  );
}
