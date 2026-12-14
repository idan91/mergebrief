import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import clsx from "clsx";

import type { ProgressTotals } from "@web/features/brief/ui/utils/progress";
import type { Brief } from "../../../../../model/types";
import type { RepoConfigContext } from "../../../../../model/utils/repo-config";
import type { BriefViewModel } from "../../../../../model/utils/view-model";
import { Provenance } from "../../Provenance";
import { CoverageLine } from "../CoverageLine";
import type { ConcernShare } from "../types";
import { Icon } from "@web/components/Icon";
import { IconNames } from "@web/components/Icon/types";
import { SplitBar } from "../SplitBar";
import styles from "./StatsCard.module.scss";

export interface StatsCardProps {
  totals: ProgressTotals;
  ownDraft: boolean;
  brief: Brief;
  model: BriefViewModel;
  repoConfig?: RepoConfigContext | null | undefined;
  shares: readonly ConcernShare[];
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
}

/** The masthead's card: concern Split, review progress and generation details. */
export function StatsCard({
  totals,
  ownDraft,
  brief,
  model,
  repoConfig,
  shares,
  className,
  ref,
}: StatsCardProps) {
  const { t } = useTranslation();
  const openFlags = totals.flagTotal - totals.flagsResolved;
  const progressLabel = ownDraft
    ? t("brief.masthead.optionalReviewProgress")
    : t("brief.masthead.reviewProgress");
  const fraction =
    totals.chunkTotal > 0 ? totals.reviewed / totals.chunkTotal : 0;
  const fillStyle = { transform: `translateX(${(fraction - 1) * 100}%)` };
  const cardClassName = clsx(styles["card"], className);

  return (
    <div className={cardClassName} data-testid="stats-card" ref={ref}>
      <SplitBar shares={shares} />
      <section className={styles["section"]} data-own-draft={ownDraft}>
        <div className={styles["counts"]}>
          <h2 className={styles["label"]}>{progressLabel}</h2>
          {t("brief.mobile.viewedSummary", {
            viewed: totals.reviewed,
            total: totals.chunkTotal,
          })}
        </div>
        {totals.chunkTotal > 0 ? (
          <span aria-hidden="true" className={styles["meter"]}>
            <span className={styles["fill"]} style={fillStyle} />
          </span>
        ) : null}
        <div className={styles["counts"]}>
          <span className={styles["open"]}>
            <Icon name={IconNames.FLAG} />
            {t("brief.masthead.openFlags", { count: openFlags })}
          </span>
          {t("brief.group.resolved", { count: totals.flagsResolved })}
        </div>
      </section>
      <section className={styles["section"]}>
        <h2 className={styles["label"]}>{t("brief.masthead.generatedBy")}</h2>
        <Provenance
          brief={brief}
          listsSplit={false}
          model={model}
          repoConfig={repoConfig}
        />
        <CoverageLine brief={brief} />
      </section>
    </div>
  );
}
