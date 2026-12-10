import { useTranslation } from "react-i18next";

import { Badge, BadgeColors } from "@web/components/Badge";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import styles from "./FailingBadge.module.scss";

export interface FailingBadgeProps {
  /** How many model providers' keys in use are failing; above zero. */
  count: number;
}

/** The Connections sub-tab's count of failing keys. A phone shows the number alone; a screen reader always hears the words. */
export function FailingBadge({ count }: FailingBadgeProps) {
  const { t } = useTranslation();
  const label = t("instance.sections.failing", { count });

  return (
    <Badge color={BadgeColors.NEGATIVE}>
      <span aria-hidden="true" className={styles["words"]}>
        {label}
      </span>
      <span aria-hidden="true" className={styles["number"]}>
        {count}
      </span>
      <ScreenReaderOnly>{label}</ScreenReaderOnly>
    </Badge>
  );
}
