import { AttachmentThumbnails, type AttachmentThumbnail } from "contract";
import sharp from "sharp";
import type { Result } from "types/utils";
import {
  PREVIEW_WEBP_EFFORT,
  RESIZE_TIMEOUT_SECONDS,
  STRIP_WEBP_EFFORT,
  THUMBNAIL_BOXES,
  THUMBNAIL_MAX_INPUT_PIXELS,
  THUMBNAIL_WEBP_QUALITY,
} from "../consts";
import { ResizeImageFailureKinds, type ResizeImageFailure } from "../types";
import { isBestServedAsIs, readImageHeader } from "./image-header";
import { sniffImageMediaType } from "./sniff-image";

type ResizeResult = Result<Uint8Array<ArrayBuffer>, ResizeImageFailure>;

// Process-wide: no image stays in libvips' operation cache after its reply,
// and each resize runs on one thread, so the four running resizes use at
// most four cores (measured no slower for four at once than the default).
sharp.cache(false);
sharp.concurrency(1);

function refuseUndecodable(error: unknown): ResizeResult {
  const reason = error instanceof Error ? error.message : String(error);
  const kind = ResizeImageFailureKinds.UNDECODABLE;
  return { ok: false, error: { kind, reason } };
}

/** A preview stands in for the original at reading size; a strip tile is always resized. */
export function isPreviewForm(form: AttachmentThumbnail): boolean {
  return form !== AttachmentThumbnails.STRIP;
}

function refuseNotWorthResizing(): ResizeResult {
  const kind = ResizeImageFailureKinds.NOT_WORTH_RESIZING;
  return { ok: false, error: { kind } };
}

/**
 * An image at the asked form's size, as WebP. The format is read from the
 * bytes before sharp sees them, because the bundled libvips also decodes SVG,
 * TIFF and HEIF. The header's size is checked before any pixel is decoded,
 * so a small file declaring a huge image is refused; every metadata block is
 * dropped, and an animated GIF gives its first frame. A preview is refused
 * when the original serves the reader as well.
 */
export async function resizeImage(
  bytes: Uint8Array,
  form: AttachmentThumbnail,
): Promise<ResizeResult> {
  if (sniffImageMediaType(bytes) === undefined) {
    return { ok: false, error: { kind: ResizeImageFailureKinds.NOT_A_RASTER } };
  }
  const header = await readImageHeader(bytes);
  if (!header.ok) {
    return refuseUndecodable(header.error);
  }
  if (header.value.pixels > THUMBNAIL_MAX_INPUT_PIXELS) {
    const kind = ResizeImageFailureKinds.TOO_MANY_PIXELS;
    return { ok: false, error: { kind } };
  }
  const box = THUMBNAIL_BOXES[form];
  const isPreview = isPreviewForm(form);
  if (isPreview && (await isBestServedAsIs(bytes, box.width))) {
    return refuseNotWorthResizing();
  }

  try {
    const thumbnail = await sharp(bytes, {
      animated: false,
      limitInputPixels: THUMBNAIL_MAX_INPUT_PIXELS,
    })
      .autoOrient()
      .resize({
        ...box,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({
        quality: THUMBNAIL_WEBP_QUALITY,
        effort: isPreview ? PREVIEW_WEBP_EFFORT : STRIP_WEBP_EFFORT,
      })
      .timeout({ seconds: RESIZE_TIMEOUT_SECONDS })
      .toBuffer();
    if (isPreview && thumbnail.byteLength >= bytes.byteLength) {
      return refuseNotWorthResizing();
    }
    return { ok: true, value: new Uint8Array(thumbnail) };
  } catch (error) {
    return refuseUndecodable(error);
  }
}
