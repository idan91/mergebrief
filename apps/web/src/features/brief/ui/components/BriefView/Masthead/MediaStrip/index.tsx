import clsx from "clsx";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { renderedLocale } from "@web/i18n/locale";
import type { HeldFocus } from "../types";
import { useRecordFocus } from "../useRecordFocus";
import { TileRow } from "./TileRow";
import type { MediaGallery } from "./types";
import { describeStripCounts } from "./utils";
import styles from "./MediaStrip.module.scss";

export interface MediaStripProps {
  gallery: MediaGallery;
  heldFocus: HeldFocus;
  className?: string | undefined;
}

/** The description's Media under its own heading, for a page no explanation leads. */
export function MediaStrip({ gallery, heldFocus, className }: MediaStripProps) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const strip = useRecordFocus<HTMLElement>(heldFocus);
  const locale = renderedLocale(i18n.resolvedLanguage);
  const stripClass = clsx(styles["strip"], className);
  const counts = describeStripCounts(t, gallery.entries, locale);

  return (
    <section
      ref={strip}
      aria-labelledby={headingId}
      className={stripClass}
      data-testid="media-strip"
    >
      <div className={styles["head"]}>
        <h2 className={styles["title"]} id={headingId}>
          {t("brief.media.title")}
        </h2>
        <span className={styles["counts"]}>
          {counts} {t("brief.media.countsSuffix")}
        </span>
      </div>
      <TileRow gallery={gallery} />
    </section>
  );
}
