import { MediaKinds } from "brief-core/media";

import { readImageReferrerPolicy } from "@web/components/Markdown/media";
import type { ImageStripEntry } from "../../../types";
import { LightboxFailed } from "../LightboxFailed";
import { LightboxZoom } from "../LightboxZoom";
import { useLightboxImageFacade } from "./useLightboxImageFacade";
import styles from "./LightboxImage.module.scss";

export interface LightboxImageProps {
  entry: ImageStripEntry;
}

/**
 * The image fitted to the stage: its preview while the original loads, then
 * the original. Actual size is the original's natural pixels as CSS pixels,
 * offered only when that is larger than the fit.
 */
export function LightboxImage({ entry }: LightboxImageProps) {
  const image = useLightboxImageFacade(entry);

  if (image.failed) {
    return (
      <LightboxFailed githubLink={entry.githubLink} kind={MediaKinds.IMAGE} />
    );
  }

  const referrerPolicy = readImageReferrerPolicy(entry.source);
  return (
    <LightboxZoom naturalSize={image.naturalSize}>
      <img
        alt={entry.alt ?? ""}
        className={styles["image"]}
        decoding="async"
        referrerPolicy={referrerPolicy}
        src={image.source}
        ref={image.mediaRef}
        onError={image.markFailed}
        onLoad={(event) => {
          image.onLoad(event.currentTarget);
        }}
      />
    </LightboxZoom>
  );
}
