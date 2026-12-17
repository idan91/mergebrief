import { MediaKinds } from "brief-core/media";
import { splitBriefSummary } from "brief-core/sanitized-markdown";
import { SummaryMediaPositions } from "brief-core/types";
import { LocalBriefKinds } from "contract";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconRotations } from "@web/components/Icon/types";
import { Markdown } from "@web/components/Markdown";
import type { Brief } from "../../../../../model/types";
import { DeltaContext } from "../../DeltaContext";
import { MediaStrip } from "../MediaStrip";
import type { MediaGallery } from "../MediaStrip/types";
import { useChangelogReserve } from "./useChangelogReserve";
import { MediaPointer } from "./MediaPointer";
import { ShownMedia } from "./ShownMedia";
import { placeSummaryMedia, startsWithHeading } from "./utils";
import styles from "./Summary.module.scss";

export interface SummaryProps {
  brief: Brief;
  statsCard?: ReactNode;
  children?: ReactNode;
  /** The brief's one media gallery; the masthead shares it with the description. */
  gallery: MediaGallery;
}

/**
 * The brief's summary with its Summary Media around the lede, then
 * the description's Media. An Overview heading leads unless the summary opens
 * with its own; a Delta summary shows no Summary Media and names itself
 * above the lede instead.
 */
export function Summary({ brief, gallery, statsCard, children }: SummaryProps) {
  const { t } = useTranslation();
  const delta = brief.artifactKind === LocalBriefKinds.DELTA;
  const placed = placeSummaryMedia(
    delta ? undefined : brief.summaryMedia,
    gallery.entries,
  );
  const [expanded, setExpanded] = useState(false);

  const { detailsRef, changelogRef } = useChangelogReserve(
    expanded,
    brief.summary,
  );
  const prose = useMemo(
    () => splitBriefSummary(brief.summary),
    [brief.summary],
  );
  const firstItem = placed.beforeLede[0] ?? placed.afterLede[0];
  const shownCount = placed.beforeLede.length + placed.afterLede.length;
  const singleImage = shownCount === 1 && firstItem?.kind === MediaKinds.IMAGE;
  const imageLayout = singleImage || undefined;
  const onlyImage = singleImage && gallery.entries.length === 1;
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;
  const openMedia = gallery.lightbox.openMedia;
  const showsHeading = !delta && !startsWithHeading(brief.summary);

  return (
    <>
      <section className={styles["summary"]} data-testid="brief-summary">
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
              <Markdown content={prose.lede} />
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
              <Markdown content={prose.changelog} />
            </div>
          ) : null}
          {placed.pointer === undefined ? null : (
            <MediaPointer pointer={placed.pointer} onOpen={openMedia} />
          )}
          {delta ? <DeltaContext brief={brief} /> : null}
        </div>
        <div ref={detailsRef} className={styles["details"]}>
          {statsCard}
        </div>
      </section>
      {children}
      <MediaStrip gallery={gallery} hideTiles={onlyImage} />
    </>
  );
}
