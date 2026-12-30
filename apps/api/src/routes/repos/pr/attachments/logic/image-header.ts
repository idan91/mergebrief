import sharp from "sharp";
import type { Result } from "types/utils";
import { PREVIEWED_MEDIA_TYPES } from "../consts";
import { sniffImageMediaType } from "./sniff-image";

const PNG_ANIMATION_CHUNK = "acTL";
const PNG_IMAGE_DATA_CHUNK = "IDAT";

export interface ImageHeader {
  /** The width the image is drawn at, its orientation applied. */
  readonly displayWidth: number;
  readonly pixels: number;
}

/** The first frame's size from the header alone; nothing is decoded, so no limit applies here. */
export async function readImageHeader(
  bytes: Uint8Array,
): Promise<Result<ImageHeader, unknown>> {
  try {
    const { width, height, autoOrient } = await sharp(bytes, {
      animated: false,
      limitInputPixels: false,
    }).metadata();
    const header = { displayWidth: autoOrient.width, pixels: width * height };
    return { ok: true, value: header };
  } catch (error) {
    return { ok: false, error };
  }
}

/** An animated PNG names its frames before its image data; sharp reads only the first of them. */
function isAnimatedPng(bytes: Uint8Array): boolean {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const animationAt = view.indexOf(PNG_ANIMATION_CHUNK);
  const imageDataAt = view.indexOf(PNG_IMAGE_DATA_CHUNK);
  return animationAt !== -1 && animationAt < imageDataAt;
}

/**
 * True when a resize to `maxWidth` would change nothing or would stop the
 * image moving. The type is read from the bytes before sharp sees them,
 * whatever upstream named them.
 */
export async function isBestServedAsIs(
  bytes: Uint8Array,
  maxWidth: number,
): Promise<boolean> {
  const mediaType = sniffImageMediaType(bytes);
  const isPreviewed =
    mediaType !== undefined && PREVIEWED_MEDIA_TYPES.has(mediaType);
  if (!isPreviewed || isAnimatedPng(bytes)) {
    return true;
  }
  const header = await readImageHeader(bytes);
  return header.ok && header.value.displayWidth <= maxWidth;
}
