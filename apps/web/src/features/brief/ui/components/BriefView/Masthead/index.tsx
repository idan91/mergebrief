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
  linkSummaryMedia,
  hasToolbar,
  totals,
  ownDraft,
  brief,
  model,
  repoConfig,
  children,
}: MastheadProps) {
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

  return (
    <div
      ref={gridRef}
      className={styles["grid"]}
      data-testid="masthead"
      data-toolbar={hasToolbar}
    >
      <Summary
        brief={brief}
        gallery={gallery}
        statsCard={statsCard}
        layout={layout}
      />
      <div ref={stackRef} className={styles["stack"]}>
        <BarGroup className={styles["facts"]} testId="masthead-facts">
          <div className={styles["generatedRow"]}>
            <GeneratedBar brief={brief} model={model} repoConfig={repoConfig} />
          </div>
          {showSplit ? (
            <div className={styles["splitRow"]}>
              <SplitBar shares={shares} />
            </div>
          ) : null}
        </BarGroup>
        <BarGroup className={styles["folds"]} testId="masthead-folds">
          {linkSummaryMedia ? (
            <InventoryMedia brief={brief} gallery={gallery} />
          ) : null}
          {children}
          <MediaLightboxScope value={gallery.lightbox}>
            <OriginalDescription description={brief.pr.description} />
          </MediaLightboxScope>
        </BarGroup>
      </div>
      <MediaStrip
        className={styles["gallery"]}
        gallery={gallery}
        hideTiles={hideTiles}
      />
    </div>
  );
}
