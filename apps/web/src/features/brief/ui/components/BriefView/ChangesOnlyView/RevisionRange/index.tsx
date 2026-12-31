import { useTranslation } from "react-i18next";
import { Icon } from "@web/components/Icon";
import {
  IconNames,
  IconRotations,
  IconSizes,
} from "@web/components/Icon/types";
import {
  CompareParams,
  type CompareParam,
} from "../../../../../model/comparison/types";
import styles from "./RevisionRange.module.scss";

export interface RevisionRangeProps {
  compare: Exclude<CompareParam, typeof CompareParams.OFF>;
  baseline: number | string;
  head: number;
}

export function RevisionRange({ compare, baseline, head }: RevisionRangeProps) {
  const { t } = useTranslation();
  const label =
    compare === CompareParams.LAST_REVIEW
      ? t("pulls.compare.lastReview")
      : t("pulls.compare.previousBrief");
  const start =
    typeof baseline === "number" ? (
      t("brief.changes.briefIndex", { index: baseline })
    ) : (
      <code>{baseline}</code>
    );

  return (
    <div className={styles["range"]} tabIndex={-1} data-revision-heading="">
      <dl>
        <dt>{label}</dt>
        <dd>{start}</dd>
      </dl>
      <Icon
        name={IconNames.ARROW_UP}
        rotation={IconRotations.QUARTER}
        size={IconSizes.LG}
      />
      <dl>
        <dt>{t("brief.changes.current")}</dt>
        <dd>{t("brief.changes.briefIndex", { index: head })}</dd>
      </dl>
    </div>
  );
}
