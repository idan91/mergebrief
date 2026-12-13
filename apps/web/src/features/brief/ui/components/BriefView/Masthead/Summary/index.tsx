import { splitBriefSummary } from "brief-core/sanitized-markdown";
import { SummaryMediaPositions } from "brief-core/types";
import { LocalBriefKinds } from "contract";
import { useTranslation } from "react-i18next";

import { useMemo, useState } from "react";
import { Button } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconRotations } from "@web/components/Icon/types";
import { Markdown } from "@web/components/Markdown";
import type { Brief } from "../../../../../model/types";
import { DeltaContext } from "../../DeltaContext";
import { MediaStrip } from "../MediaStrip";
import type { MediaGallery } from "../MediaStrip/types";
import { MediaPointer } from "./MediaPointer";
import { ShownMedia } from "./ShownMedia";
import { placeSummaryMedia, startsWithHeading } from "./utils";
import styles from "./Summary.module.scss";

export interface SummaryProps {
  brief: Brief;
  /** The brief's one media gallery; the masthead shares it with the description. */
  gallery: MediaGallery;
}

/**
 * The brief's summary with its Summary Media around the lede, then
 * the description's Media. An Overview heading leads unless the summary opens
 * with its own; a Delta summary shows no Summary Media and names itself
 * above the lede instead.
 */
export function Summary({ brief, gallery }: SummaryProps) {
  const { t } = useTranslation();
  const delta = brief.artifactKind === LocalBriefKinds.DELTA;
  const placed = placeSummaryMedia(
    delta ? undefined : brief.summaryMedia,
    gallery.entries,
  );
  const [expanded, setExpanded] = useState(false);
  const prose = useMemo(
    () => splitBriefSummary(brief.summary),
    [brief.summary],
  );
  const rotation = expanded ? IconRotations.HALF : IconRotations.NONE;
  const openMedia = gallery.lightbox.openMedia;
  const showsHeading = !delta && !startsWithHeading(brief.summary);

  return (
    <section
      className={`${styles["summary"] ?? ""} reveal`}
      data-testid="brief-summary"
    >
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
        entries={placed.beforeLede}
        position={SummaryMediaPositions.BEFORE_LEDE}
        onOpen={openMedia}
      />
      <div className={styles["prose"]} data-lede="true">
        <Markdown content={prose.lede} />
      </div>
      <ShownMedia
        entries={placed.afterLede}
        position={SummaryMediaPositions.AFTER_LEDE}
        onOpen={openMedia}
      />
      {prose.changelog === undefined ? null : (
        <>
          <Button
            aria-expanded={expanded}
            variant="ghost"
            size="sm"
            className={styles["changelog"]}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded
              ? t("brief.summarySection.hideChangelog")
              : t("brief.summarySection.showChangelog")}
            <Icon name={IconNames.CARET_DOWN} rotation={rotation} />
          </Button>
          {expanded ? (
            <div className={styles["prose"]}>
              <Markdown content={prose.changelog} />
            </div>
          ) : null}
        </>
      )}
      {placed.pointer === undefined ? null : (
        <MediaPointer pointer={placed.pointer} onOpen={openMedia} />
      )}
      {delta ? <DeltaContext brief={brief} /> : null}
      <MediaStrip gallery={gallery} />
    </section>
  );
}
