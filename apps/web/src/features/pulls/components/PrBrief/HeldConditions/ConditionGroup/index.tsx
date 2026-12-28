import { useId } from "react";

import { Icon } from "@web/components/Icon";
import { IconSizes, type IconName } from "@web/components/Icon/types";
import type { HeldCondition } from "@web/utils/unmet-conditions/types";
import { AnyGroupItem } from "../AnyGroupItem";
import { ConditionItem } from "../ConditionItem";
import type { HeldGroupHeadingLevel } from "../types";
import { shapeConditionRow } from "../utils";
import styles from "./ConditionGroup.module.scss";

export interface ConditionGroupProps {
  conditions: readonly HeldCondition[];
  headingLevel: HeldGroupHeadingLevel;
  icon: IconName;
  title: string;
}

/** One titled group of conditions; absent while it holds none. */
export function ConditionGroup({
  conditions,
  headingLevel: Heading,
  icon,
  title,
}: ConditionGroupProps) {
  const titleId = useId();
  if (conditions.length === 0) {
    return null;
  }

  const rows = conditions.map(shapeConditionRow);
  return (
    <div className={styles["group"]}>
      <Heading className={styles["title"]} id={titleId}>
        <Icon name={icon} size={IconSizes.MD} />
        {title}
      </Heading>
      <ul aria-labelledby={titleId} className={styles["rows"]}>
        {rows.map(({ key, group, member }) =>
          group === undefined ? (
            <ConditionItem condition={member} key={key} />
          ) : (
            <AnyGroupItem group={group} key={key} />
          ),
        )}
      </ul>
    </div>
  );
}
