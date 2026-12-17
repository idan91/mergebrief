import { useTranslation } from "react-i18next";

import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import type { GroupView } from "../../../../model/utils/view-model";
import styles from "./GroupPosition.module.scss";

export interface GroupPositionProps {
  group: GroupView;
  total: number;
  card?: boolean;
}

export function GroupPosition({ group, total, card }: GroupPositionProps) {
  const { t } = useTranslation();
  const ordinal = { index: group.index + 1, total };
  const position = t("brief.group.position", ordinal);
  const label = t("brief.group.groupOf", ordinal);
  const cardInset = card ? "" : undefined;

  return (
    <span className={styles["position"]} data-card={cardInset}>
      <span aria-hidden="true">{position}</span>
      <ScreenReaderOnly>{label}</ScreenReaderOnly>
    </span>
  );
}
