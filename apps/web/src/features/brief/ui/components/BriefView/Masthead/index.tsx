import { useRef, type ReactNode } from "react";

import { BarGroup } from "@web/components/CollapsibleBar/BarGroup";
import { MediaLightboxScope } from "@web/components/Markdown/context";
import type { ProgressTotals } from "@web/features/brief/ui/utils/progress";
import {
  ExplanationStates,
  type ExplanationState,
} from "../../../../explanation/types";
import { isExplained } from "../../../../explanation/utils";
import type { Brief } from "../../../../model/types";
import type { RepoConfigContext } from "../../../../model/utils/repo-config";
import type { BriefViewModel } from "../../../../model/utils/view-model";
import { PANEL_ROWS_ATTR } from "../reading/useHeldCardPosition";
import { BriefOverview } from "./BriefOverview";
import { FactBars } from "./FactBars";
import { MediaRow } from "./MediaRow";
import { MediaStrip } from "./MediaStrip";
import { MediaLightbox } from "./MediaStrip/MediaLightbox";
import { deriveSummaryLayout } from "./Summary/utils";
import { useMediaGallery } from "./MediaStrip/useMediaGallery";
import { OriginalDescription } from "./OriginalDescription";
import { OverviewSlot } from "./OverviewSlot";
import { ReviewTitle } from "./ReviewTitle";
import { StatsCard } from "./StatsCard";
import { Summary } from "./Summary";
import { computeConcernShares, countWords } from "./utils";
import { useOpenPanelReserve } from "./useOpenPanelReserve";
import styles from "./Masthead.module.scss";

export interface MastheadProps {
  /** The page's explanation. With one, the page is a single column and the stats join the Code review panel. */
  explanation?: ExplanationState;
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
  explanation = ExplanationStates.OFF,
  hasToolbar,
  totals,
  ownDraft,
  brief,
  model,
  repoConfig,
  children,
}: MastheadProps) {
  const { gridRef, stackRef } = useOpenPanelReserve();
  const explained = isExplained(explanation);
  const current = explanation === ExplanationStates.CURRENT;
  const gallery = useMediaGallery(brief);
  const layout = deriveSummaryLayout(brief, gallery.entries);
  const mediaCount = gallery.entries.length;
  const overviewShowsAll = layout.singleImage && mediaCount === 1;
  const showsRow = current && mediaCount > 0;
  const showsStrip = !current && !overviewShowsAll && mediaCount > 0;
  const shares = computeConcernShares(brief.concernView, model.unattributed);
  const overviewWords = countWords(brief.summary);
  const overviewFocus = useRef(false);
  const mediaFocus = useRef(false);

  // The explanation takes the summary's place; a delta still leads with its own.
  const foldSummary = current && !layout.delta;

  const statsCard = (
    <StatsCard
      totals={totals}
      ownDraft={ownDraft}
      brief={brief}
      model={model}
      repoConfig={repoConfig}
      shares={shares}
      framed={!explained}
    />
  );

  const summary = (
    <Summary
      brief={brief}
      statsCard={explained ? undefined : statsCard}
      gallery={gallery}
      layout={layout}
      folded={foldSummary}
    />
  );

  return (
    <div
      ref={gridRef}
      className={styles["masthead"]}
      data-explained={explained || undefined}
      data-testid="masthead"
      data-toolbar={hasToolbar}
    >
      {foldSummary ? null : (
        <OverviewSlot heldFocus={overviewFocus} className={styles["overview"]}>
          {summary}
        </OverviewSlot>
      )}
      <div
        ref={stackRef}
        className={styles["review"]}
        {...{ [PANEL_ROWS_ATTR]: "" }}
      >
        {explained ? (
          <ReviewTitle
            groupCount={brief.changeGroups.length}
            chunkCount={totals.chunkTotal}
          />
        ) : (
          <FactBars
            brief={brief}
            model={model}
            repoConfig={repoConfig}
            shares={shares}
          />
        )}
        <BarGroup className={styles["folds"]} testId="masthead-folds">
          {explained ? statsCard : null}
          {showsRow ? (
            <MediaRow gallery={gallery} heldFocus={mediaFocus} />
          ) : null}
          {children}
          {foldSummary ? (
            <BriefOverview heldFocus={overviewFocus} words={overviewWords}>
              {summary}
            </BriefOverview>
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
