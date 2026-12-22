import { useTranslation } from "react-i18next";
import { useRef, type ReactNode } from "react";

import { BarGroup } from "@web/components/CollapsibleBar/BarGroup";
import { MediaLightboxScope } from "@web/components/Markdown/context";
import type { ProgressTotals } from "@web/features/brief/ui/utils/progress";
import type { Brief } from "../../../../model/types";
import type { RepoConfigContext } from "../../../../model/utils/repo-config";
import type { BriefViewModel } from "../../../../model/utils/view-model";
import { PANEL_ROWS_ATTR } from "../reading/useHeldCardPosition";
import { BriefOverview } from "./BriefOverview";
import { MediaStrip } from "./MediaStrip";
import { deriveSummaryLayout } from "./Summary/utils";
import { useMediaGallery } from "./MediaStrip/useMediaGallery";
import { OriginalDescription } from "./OriginalDescription";
import { OverviewSlot } from "./OverviewSlot";
import { StatsCard } from "./StatsCard";
import { InventoryMedia } from "../../CombinedInventory/InventoryMedia";
import { Summary } from "./Summary";
import { computeConcernShares } from "./utils";
import styles from "./Masthead.module.scss";

export interface MastheadProps {
  /** A current explanation leads the page, so the Overview folds into a row. */
  combined?: boolean;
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
  const gallery = useMediaGallery(brief);
  const layout = deriveSummaryLayout(brief, gallery.entries);
  const hideTiles = layout.singleImage && gallery.entries.length === 1;
  const shares = computeConcernShares(brief.concernView, model.unattributed);
  const heldFocus = useRef(false);

  // The explanation takes the summary's place; a delta still leads with its own.
  const foldSummary = combined && !layout.delta;

  const summary = (
    <Summary
      brief={brief}
      gallery={gallery}
      layout={layout}
      folded={foldSummary}
    />
  );

  return (
    <div
      className={styles["masthead"]}
      data-testid="masthead"
      data-toolbar={hasToolbar}
    >
      {foldSummary ? null : (
        <OverviewSlot heldFocus={heldFocus}>{summary}</OverviewSlot>
      )}
      <div className={styles["review"]} {...{ [PANEL_ROWS_ATTR]: "" }}>
        <div className={styles["reviewTitle"]}>
          <h2>{t("combined.explanation.review")}</h2>
          <span>
            {t("combined.explanation.groups", {
              count: brief.changeGroups.length,
            })}{" "}
            · {t("combined.explanation.chunks", { count: totals.chunkTotal })}
          </span>
        </div>
        <BarGroup className={styles["folds"]} testId="masthead-folds">
          <StatsCard
            totals={totals}
            ownDraft={ownDraft}
            brief={brief}
            model={model}
            repoConfig={repoConfig}
            shares={shares}
          />
          {linkSummaryMedia ? (
            <InventoryMedia brief={brief} gallery={gallery} />
          ) : null}
          {children}
          {foldSummary ? (
            <BriefOverview heldFocus={heldFocus}>{summary}</BriefOverview>
          ) : null}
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
