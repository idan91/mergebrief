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
import OneStep from "./range-one.svg?react";
import TwoSteps from "./range-two.svg?react";
import ThreeSteps from "./range-three.svg?react";
import styles from "./RevisionRange.module.scss";

const REVISION_STEPS = [OneStep, TwoSteps, ThreeSteps];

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
  const distance = typeof baseline === "number" ? head - baseline : 0;
  const Steps = REVISION_STEPS[distance - 1];
  const showCount = distance > REVISION_STEPS.length;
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
      <span className={styles["connector"]} aria-hidden="true">
        {Steps ? (
          <Steps className={styles["steps"]} />
        ) : (
          <>
            {showCount ? <span>+{distance}</span> : null}
            <Icon
              name={IconNames.ARROW_UP}
              rotation={IconRotations.QUARTER}
              size={IconSizes.LG}
            />
          </>
        )}
      </span>
      <dl>
        <dt>{t("brief.changes.current")}</dt>
        <dd>{t("brief.changes.briefIndex", { index: head })}</dd>
      </dl>
    </div>
  );
}
