import { groupByConfiguredCondition } from "i18n";
import { useTranslation } from "react-i18next";

import type { HeldAnyGroup } from "@web/utils/unmet-conditions/types";
import { ConditionItem } from "../ConditionItem";
import styles from "./AnyGroupItem.module.scss";

export interface AnyGroupItemProps {
  group: HeldAnyGroup;
}

/** An `any` group: one passing member is enough, so its members nest under one line. */
export function AnyGroupItem({ group }: AnyGroupItemProps) {
  const { t } = useTranslation();
  const members = groupByConfiguredCondition(group.conditions);
  const rows = members.map((member) => ({
    key: JSON.stringify(member),
    member,
  }));

  return (
    <li className={styles["group"]} data-testid="held-any-group">
      <span>{t("triggerCondition.anyGroup")}</span>
      <ul className={styles["members"]}>
        {rows.map(({ key, member }) => (
          <ConditionItem condition={member} key={key} />
        ))}
      </ul>
    </li>
  );
}
