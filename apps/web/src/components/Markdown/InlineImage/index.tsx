import type { ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";

import { ImageOpener } from "@web/components/ImageOpener";
import { MediaFailedRow } from "@web/components/MediaFailedRow";
import { MediaFailedRowKinds } from "@web/components/MediaFailedRow/types";
import { usePreviewedImage } from "@web/hooks/usePreviewedImage";
import {
  useAttachmentScope,
  useInsideLink,
  useMediaLightbox,
} from "../context";
import { readImageReferrerPolicy, readOutsideImageHost } from "../media";
import { dropOriginalSource, readOriginalSource } from "../original-source";
import { readInlinePreviewSource, readLightboxMediaKey } from "./utils";

export type InlineImageProps = ComponentProps<"img"> & ExtraProps;

export function InlineImage({
  node,
  src,
  alt,
  ...imageProps
}: InlineImageProps) {
  const originalAddress = readOriginalSource(node);
  const scope = useAttachmentScope();
  const previewSource = readInlinePreviewSource(scope, originalAddress);
  const { mediaRef, failed, markFailed, shownSource } = usePreviewedImage(
    src,
    previewSource,
  );
  const domAttributes = dropOriginalSource(imageProps);
  const lightbox = useMediaLightbox();
  const mediaKey = readLightboxMediaKey(lightbox, originalAddress);
  const insideLink = useInsideLink();

  const outsideHost = readOutsideImageHost(src);
  const staysUnloaded = failed || outsideHost !== undefined;

  if (staysUnloaded) {
    return (
      <MediaFailedRow
        alt={alt}
        kind={MediaFailedRowKinds.IMAGE}
        linked={insideLink}
        originalAddress={originalAddress}
        outsideHost={outsideHost}
      />
    );
  }

  const referrerPolicy = readImageReferrerPolicy(src);
  const image = (
    <img
      {...domAttributes}
      alt={alt}
      decoding="async"
      loading="lazy"
      ref={mediaRef}
      referrerPolicy={referrerPolicy}
      src={shownSource}
      onError={markFailed}
    />
  );
  const opensLightbox =
    lightbox !== undefined && mediaKey !== undefined && !insideLink;
  if (!opensLightbox) {
    return image;
  }

  return (
    <ImageOpener
      alt={alt}
      onOpen={(opener) => {
        lightbox.openMedia(mediaKey, opener);
      }}
    >
      {image}
    </ImageOpener>
  );
}
