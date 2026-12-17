import clsx from "clsx";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { renderedLocale } from "@web/i18n/locale";
import { MediaLightbox } from "./MediaLightbox";
import { MediaTile } from "./MediaTile";
import type { MediaGallery } from "./types";
import { describeStripCounts } from "./utils";
import styles from "./MediaStrip.module.scss";

export interface MediaStripProps {
  gallery: MediaGallery;
  hideTiles?: boolean;
  className?: string | undefined;
}

/**
 * A thumbnail for every Media item in the description, each opening the
 * lightbox at its place; nothing when the description has none.
 */
export function MediaStrip({ gallery, hideTiles, className }: MediaStripProps) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const { entries, lightbox } = gallery;

  if (entries.length === 0) {
    return null;
  }

  if (hideTiles) {
    return <MediaLightbox gallery={gallery} />;
  }

  const locale = renderedLocale(i18n.resolvedLanguage);
  const stripClass = clsx(styles["strip"], className);
  const counts = describeStripCounts(t, entries, locale);
  return (
    <section
      aria-labelledby={headingId}
      className={stripClass}
      data-testid="media-strip"
    >
      <div className={styles["head"]}>
        <h2 className={styles["title"]} id={headingId}>
          {t("brief.media.title")}
        </h2>
        <span className={styles["counts"]}>{counts}</span>
      </div>
      <ul className={styles["row"]}>
        {entries.map((entry) => (
          <MediaTile
            entry={entry}
            key={entry.key}
            onOpen={lightbox.openMedia}
          />
        ))}
      </ul>
      <MediaLightbox gallery={gallery} />
    </section>
  );
}
