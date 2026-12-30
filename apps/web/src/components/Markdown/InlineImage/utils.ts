import { buildAddressMediaKey, type MediaKey } from "brief-core/media";
import { AttachmentThumbnails } from "contract";

import type { AttachmentScope, MediaLightboxHandle } from "../context";
import { buildThumbnailPath } from "../media";

/** The strip key of the address the author wrote, when the lightbox holds it; a comment image has no lightbox. */
export function readLightboxMediaKey(
  lightbox: MediaLightboxHandle | undefined,
  originalAddress: string | undefined,
): MediaKey | undefined {
  if (lightbox === undefined || originalAddress === undefined) {
    return undefined;
  }
  const key = buildAddressMediaKey(originalAddress);
  const heldByLightbox = key !== undefined && lightbox.hasMedia(key);
  return heldByLightbox ? key : undefined;
}

/** The preview of an image the proxy serves, by the address the author wrote; an image inside a link has none on record. */
export function readInlinePreviewSource(
  scope: AttachmentScope | undefined,
  originalAddress: string | undefined,
): string | undefined {
  if (scope === undefined || originalAddress === undefined) {
    return undefined;
  }
  return buildThumbnailPath(
    scope,
    originalAddress,
    AttachmentThumbnails.INLINE,
  );
}
