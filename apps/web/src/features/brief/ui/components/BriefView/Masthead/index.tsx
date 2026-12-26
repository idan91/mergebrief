import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";

import { BarGroup } from "@web/components/CollapsibleBar/BarGroup";
import { useOpenPanelReserve } from "./useOpenPanelReserve";
import { MediaLightboxScope } from "@web/components/Markdown/context";
import type { ProgressTotals } from "@web/features/brief/ui/utils/progress";
import type { Brief } from "../../../../model/types";
import type { RepoConfigContext } from "../../../../model/utils/repo-config";
import type { BriefViewModel } from "../../../../model/utils/view-model";
import { GeneratedBar } from "./GeneratedBar";
import { MediaStrip } from "./MediaStrip";
import { deriveSummaryLayout } from "./Summary/utils";
import { useMediaGallery } from "./MediaStrip/useMediaGallery";
import { OriginalDescription } from "./OriginalDescription";
import { SplitBar } from "./SplitBar";
import { StatsCard } from "./StatsCard";
import { InventoryMedia } from "../../CombinedInventory/InventoryMedia";
import { Summary } from "./Summary";
import { computeConcernShares, hasConcernSplit } from "./utils";
import styles from "./Masthead.module.scss";

export interface MastheadProps {
  combined?: boolean;
  inventoryLinks?: ReactNode;
  linkSummaryMedia?: boolean;
  hasToolbar: boolean;
  totals: ProgressTotals;
  ownDraft: boolean;
  brief: Brief;
  model: BriefViewModel;
  repoConfig?: RepoConfigContext | null | undefined;
  /** The fold rows before Original description, in reading order. */
  children: ReactNode;
}

export function Masthead({
  combined = false,
  inventoryLinks,
  linkSummaryMedia,
  hasToolbar,
  totals,
  ownDraft,
  brief,
  model,
  repoConfig,
  children,
}: MastheadProps) {
  const { t } = useTranslation();
  const { gridRef, stackRef } = useOpenPanelReserve();
  const gallery = useMediaGallery(brief);
  const layout = deriveSummaryLayout(brief, gallery.entries);
  const hideTiles = layout.singleImage && gallery.entries.length === 1;
  const shares = computeConcernShares(brief.concernView, model.unattributed);
  const showSplit = hasConcernSplit(shares);

  const statsCard = (
    <StatsCard
      totals={totals}
      ownDraft={ownDraft}
      brief={brief}
      className={styles["card"]}
      model={model}
      repoConfig={repoConfig}
      shares={shares}
    />
  );

  const summary = (
    <Summary
      brief={brief}
      gallery={gallery}
      statsCard={combined ? undefined : statsCard}
      layout={layout}
    />
  );
  return (
    <div
      data-combined={combined || undefined}
      ref={gridRef}
      className={styles["grid"]}
      data-testid="masthead"
      data-toolbar={hasToolbar}
    >
      {combined ? inventoryLinks : null}
      {combined && layout.delta ? summary : null}
      {combined ? (
        <div className={styles["reviewTitle"]}>
          <h2>{t("combined.explanation.review")}</h2>
          <span>
            {t("combined.explanation.groups", {
              count: brief.changeGroups.length,
            })}{" "}
            · {t("combined.explanation.chunks", { count: totals.chunkTotal })}
          </span>
        </div>
      ) : (
        summary
      )}
      <div ref={stackRef} className={styles["stack"]}>
        {combined ? null : (
          <BarGroup className={styles["facts"]} testId="masthead-facts">
            <div className={styles["generatedRow"]}>
              <GeneratedBar
                brief={brief}
                model={model}
                repoConfig={repoConfig}
              />
            </div>
            {showSplit ? (
              <div className={styles["splitRow"]}>
                <SplitBar shares={shares} />
              </div>
            ) : null}
          </BarGroup>
        )}
        <BarGroup className={styles["folds"]} testId="masthead-folds">
          {combined ? statsCard : null}
          {linkSummaryMedia ? (
            <InventoryMedia brief={brief} gallery={gallery} />
          ) : null}
          {children}
          {combined ? null : inventoryLinks}
          <MediaLightboxScope value={gallery.lightbox}>
            <OriginalDescription description={brief.pr.description} />
          </MediaLightboxScope>
        </BarGroup>
        {combined && !layout.delta ? (
          <details className={styles["overview"]}>
            <summary>{t("combined.explanation.overview")}</summary>
            {summary}
          </details>
        ) : null}
      </div>
      <MediaStrip
        className={styles["gallery"]}
        gallery={gallery}
        hideTiles={hideTiles}
      />
    </div>
  );
}
