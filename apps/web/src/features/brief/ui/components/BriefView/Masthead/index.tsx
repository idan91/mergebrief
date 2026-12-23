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
import { MediaRow } from "./MediaRow";
import { MediaStrip } from "./MediaStrip";
import { MediaLightbox } from "./MediaStrip/MediaLightbox";
import { deriveSummaryLayout } from "./Summary/utils";
import { useMediaGallery } from "./MediaStrip/useMediaGallery";
import { OriginalDescription } from "./OriginalDescription";
import { OverviewSlot } from "./OverviewSlot";
import { StatsCard } from "./StatsCard";
import { Summary } from "./Summary";
import { computeConcernShares } from "./utils";
import styles from "./Masthead.module.scss";

export interface MastheadProps {
  /** A current explanation leads the page, so the Overview and the Media fold into rows. */
  combined?: boolean;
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
  const mediaCount = gallery.entries.length;
  const overviewShowsAll = layout.singleImage && mediaCount === 1;
  const showsRow = combined && mediaCount > 0;
  const showsStrip = !combined && !overviewShowsAll && mediaCount > 0;
  const shares = computeConcernShares(brief.concernView, model.unattributed);
  const overviewFocus = useRef(false);
  const mediaFocus = useRef(false);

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
        <OverviewSlot heldFocus={overviewFocus}>{summary}</OverviewSlot>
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
          {showsRow ? (
            <MediaRow gallery={gallery} heldFocus={mediaFocus} />
          ) : null}
          {children}
          {foldSummary ? (
            <BriefOverview heldFocus={overviewFocus}>{summary}</BriefOverview>
          ) : null}
          <MediaLightboxScope value={gallery.lightbox}>
            <OriginalDescription description={brief.pr.description} />
          </MediaLightboxScope>
        </BarGroup>
      </div>
      {showsStrip ? (
        <MediaStrip
          className={styles["gallery"]}
          gallery={gallery}
          heldFocus={mediaFocus}
        />
      ) : null}
      {mediaCount > 0 ? <MediaLightbox gallery={gallery} /> : null}
    </div>
  );
}
