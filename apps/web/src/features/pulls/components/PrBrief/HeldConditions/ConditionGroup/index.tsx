import { useId } from "react";
import { UnmetConditionKinds } from "types/trigger-conditions";

import { Icon } from "@web/components/Icon";
import { IconSizes, type IconName } from "@web/components/Icon/types";
import type { HeldCondition } from "@web/utils/unmet-conditions/types";
import { AnyGroupItem } from "../AnyGroupItem";
import { ConditionItem } from "../ConditionItem";
import type { HeldGroupHeadingLevel } from "../types";
import styles from "./ConditionGroup.module.scss";

export interface ConditionGroupProps {
  conditions: readonly HeldCondition[];
  headingLevel: HeldGroupHeadingLevel;
  icon: IconName;
  title: string;
}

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

  return (
    <div className={styles["group"]}>
      <Heading className={styles["title"]} id={titleId}>
        <Icon name={icon} size={IconSizes.MD} />
        {title}
      </Heading>
      <ul aria-labelledby={titleId} className={styles["rows"]}>
        {conditions.map((condition) => {
          // No two unmet items share their content, so it is a stable React key.
          const key = JSON.stringify(condition);
          return condition.kind === UnmetConditionKinds.ANY ? (
            <AnyGroupItem group={condition} key={key} />
          ) : (
            <ConditionItem
              condition={{ setBy: condition.setBy, items: [condition] }}
              key={key}
            />
          );
        })}
      </ul>
    </div>
  );
}
