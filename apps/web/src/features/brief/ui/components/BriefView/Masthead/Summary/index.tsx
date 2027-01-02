import { splitBriefSummary } from "brief-core/sanitized-markdown";
import { SummaryMediaPositions } from "brief-core/types";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconRotations } from "@web/components/Icon/types";
import { Markdown } from "@web/components/Markdown";
import type { Brief } from "../../../../../model/types";
import { DeltaContext } from "../../DeltaContext";
import type { SummaryLayout } from "./types";
import type { MediaGallery } from "../MediaStrip/types";
import { useChangelogReserve } from "./useChangelogReserve";
import { MediaPointer } from "./MediaPointer";
import { ShownMedia } from "./ShownMedia";
import { startsWithHeading } from "./utils";
import styles from "./Summary.module.scss";

export interface SummaryProps {
  brief: Brief;
  /** The card beside the summary, while no explanation leads the page. */
  statsCard?: ReactNode;
  layout: SummaryLayout;
  /** Inside a fold row that already names it. */
  folded?: boolean;
  /** The brief's one media gallery; the masthead shares it with the description. */
  gallery: MediaGallery;
}

export function Summary({
  brief,
  statsCard,
  gallery,
  layout,
  folded = false,
}: SummaryProps) {
  const { t } = useTranslation();
  const { placed, singleImage, delta } = layout;
  const [expanded, setExpanded] = useState(false);
  const { detailsRef, changelogRef } = useChangelogReserve(
    expanded,
    brief.summary,
  );

  const prose = useMemo(
    () => splitBriefSummary(brief.summary),
    [brief.summary],
  );
  const leads = !folded && !statsCard;
  const imageLayout = singleImage || undefined;
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;
  const openMedia = gallery.lightbox.openMedia;
  const showsHeading = !delta && !folded && !startsWithHeading(brief.summary);

  return (
    <section
      className={styles["summary"]}
      data-leads={leads || undefined}
      data-testid="brief-summary"
    >
      <div className={styles["intro"]}>
        <div className={styles["overview"]} data-image={imageLayout}>
          {delta ? (
            <div className={styles["eyebrow"]}>
              {t("brief.summarySection.eyebrowDelta")}
            </div>
          ) : null}
          {showsHeading ? (
            <h2 className={styles["heading"]}>
              {t("brief.summarySection.heading")}
            </h2>
          ) : null}

          <ShownMedia
            className={styles["preview"]}
            entries={placed.beforeLede}
            position={SummaryMediaPositions.BEFORE_LEDE}
            onOpen={openMedia}
          />
          <div className={styles["prose"]} data-lede="true">
            <Markdown content={prose.lede} underSectionHeading />
          </div>
          <ShownMedia
            className={styles["preview"]}
            entries={placed.afterLede}
            position={SummaryMediaPositions.AFTER_LEDE}
            onOpen={openMedia}
          />
          <div className={styles["extra"]}>
            {prose.changelog === undefined ? null : (
              <Button
                aria-expanded={expanded}
                variant="ghost"
                size="sm"
                className={styles["changelog"]}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded
                  ? t("brief.summarySection.hideChangelog")
                  : t("brief.summarySection.showChangelog")}
                <Icon name={IconNames.CARET_DOWN} rotation={rotation} />
              </Button>
            )}
          </div>
        </div>
        {expanded && prose.changelog !== undefined ? (
          <div ref={changelogRef} className={styles["prose"]} data-changelog>
            <Markdown content={prose.changelog} underSectionHeading />
          </div>
        ) : null}
        {placed.pointer === undefined ? null : (
          <MediaPointer
            folded={folded}
            pointer={placed.pointer}
            onOpen={openMedia}
          />
        )}
        {delta ? <DeltaContext brief={brief} /> : null}
      </div>
      {statsCard ? (
        <div ref={detailsRef} className={styles["details"]}>
          {statsCard}
        </div>
      ) : null}
    </section>
  );
}
