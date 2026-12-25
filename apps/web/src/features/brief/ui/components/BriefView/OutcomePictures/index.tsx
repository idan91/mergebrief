import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { PicturesVisual } from "types/explanation";

import { InlineCodeText } from "@web/components/InlineCodeText";
import type { Brief } from "../../../../model/types";
import { MediaLightbox } from "../Masthead/MediaStrip/MediaLightbox";
import { useMediaGallery } from "../Masthead/MediaStrip/useMediaGallery";
import { Picture } from "./Picture";
import { findImage } from "./utils";
import styles from "./OutcomePictures.module.scss";

export interface OutcomePicturesProps {
  brief: Brief;
  visual: PicturesVisual;
}

/** The author's before and after pictures of a screen, opening in the description's own viewer. */
export function OutcomePictures({ brief, visual }: OutcomePicturesProps) {
  const { t } = useTranslation();
  const captionId = useId();
  const gallery = useMediaGallery(brief);
  const { openMedia } = gallery.lightbox;
  const before = findImage(gallery.entries, visual.before);
  const after = findImage(gallery.entries, visual.after);
  if (!after) {
    return null;
  }

  return (
    <>
      <figure
        className={styles["pictures"]}
        aria-labelledby={captionId}
        data-kind={visual.kind}
      >
        <figcaption id={captionId}>
          <InlineCodeText text={visual.caption} />
        </figcaption>
        <div className={styles["pair"]}>
          {before ? (
            <Picture
              label={t("brief.outcome.before")}
              entry={before}
              onOpen={openMedia}
            />
          ) : null}
          <Picture
            label={t("brief.outcome.after")}
            entry={after}
            onOpen={openMedia}
          />
        </div>
      </figure>
      <MediaLightbox gallery={gallery} />
    </>
  );
}
