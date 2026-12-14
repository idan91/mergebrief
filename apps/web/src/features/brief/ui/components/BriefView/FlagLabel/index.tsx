import { useTranslation } from "react-i18next";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import type { ProgressTotals } from "../../../utils/progress";
import styles from "./FlagLabel.module.scss";

export interface FlagLabelProps {
  totals: ProgressTotals;
}

export function FlagLabel({ totals }: FlagLabelProps) {
  const { t } = useTranslation();
  const hasOpenFlags = totals.flagTotal > totals.flagsResolved;
  return (
    <span className={styles["flagLabel"]} data-active={hasOpenFlags}>
      <Icon name={IconNames.FLAG} size={IconSizes.SM} />
      {t("brief.header.flags")}
    </span>
  );
}
