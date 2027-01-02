import { ImageOpener } from "@web/components/ImageOpener";
import type { MediaLightboxHandle } from "@web/components/Markdown/context";
import { readImageReferrerPolicy } from "@web/components/Markdown/media";
import { MediaFailedRow } from "@web/components/MediaFailedRow";
import { MediaFailedRowKinds } from "@web/components/MediaFailedRow/types";
import { usePreviewedImage } from "@web/hooks/usePreviewedImage";
import type { ImageStripEntry } from "../../../MediaStrip/types";
import type { ShownImageStyle } from "../types";
import styles from "./ShownImage.module.scss";

export interface ShownImageProps {
  entry: ImageStripEntry;
  onOpen: MediaLightboxHandle["openMedia"];
}

function buildHeldPlace(
  size: ImageStripEntry["statedSize"],
): ShownImageStyle | undefined {
  if (size === undefined) {
    return undefined;
  }
  return {
    "--shown-image-width": `${size.width}px`,
    "--shown-image-ratio": `${size.width} / ${size.height}`,
  };
}

/** A shown image at a capped height that opens the lightbox at its place, or the failed row. */
export function ShownImage({ entry, onOpen }: ShownImageProps) {
  const { mediaRef, failed, markFailed, shownSource } = usePreviewedImage(
    entry.source,
    entry.previewSource,
  );

  if (failed) {
    return (
      <MediaFailedRow
        alt={entry.alt}
        kind={MediaFailedRowKinds.IMAGE}
        originalAddress={entry.githubLink}
      />
    );
  }

  const referrerPolicy = readImageReferrerPolicy(entry.source);
  const openerName = entry.alt ?? entry.caption;
  const sizedMark = entry.statedSize === undefined ? undefined : "";
  const heldPlace = buildHeldPlace(entry.statedSize);
  return (
    <ImageOpener
      alt={openerName}
      onOpen={(opener) => {
        onOpen(entry.key, opener);
      }}
    >
      <img
        alt={entry.alt ?? ""}
        className={styles["image"]}
        data-sized={sizedMark}
        decoding="async"
        height={entry.statedSize?.height}
        loading="lazy"
        ref={mediaRef}
        referrerPolicy={referrerPolicy}
        src={shownSource}
        style={heldPlace}
        width={entry.statedSize?.width}
        onError={markFailed}
      />
    </ImageOpener>
  );
}
