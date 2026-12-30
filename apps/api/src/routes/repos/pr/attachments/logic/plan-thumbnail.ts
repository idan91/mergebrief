import type { AttachmentThumbnail } from "contract";
import type { Result } from "types/utils";
import {
  PREVIEW_HEADER_BYTES,
  PREVIEW_MIN_SOURCE_BYTES,
  PREVIEWED_MEDIA_TYPES,
  THUMBNAIL_BOXES,
} from "../consts";
import {
  ThumbnailFailureKinds,
  type AttachmentBytes,
  type MediaStreamBudget,
  type PlannedThumbnail,
  type ThumbnailFailure,
} from "../types";
import { isBestServedAsIs } from "./image-header";
import { isAttachmentMediaType } from "./media-type";
import { readStreamHead } from "./peek-stream";
import { readMaxSourceBytes } from "./render-thumbnail";
import { isPreviewForm } from "./resize-image";

type PlanResult = Result<PlannedThumbnail, ThumbnailFailure>;

/** The type and the named size alone rule a resize out, so not one byte has to be read. */
function isServedUnread(
  budget: MediaStreamBudget,
  { contentType, extent }: AttachmentBytes,
): boolean {
  if (!PREVIEWED_MEDIA_TYPES.has(contentType)) {
    return true;
  }
  if (extent === undefined) {
    return false;
  }
  const { total } = extent;
  return (
    total <= PREVIEW_MIN_SOURCE_BYTES || total > readMaxSourceBytes(budget)
  );
}

/**
 * Whether the asked form is the original itself. Decided before a resize turn
 * and from the leading bytes at most, so such an image streams with no wait
 * and is never held in memory whole.
 */
export async function planThumbnail(
  budget: MediaStreamBudget,
  original: AttachmentBytes,
  form: AttachmentThumbnail,
): Promise<PlanResult> {
  const isPreview =
    isPreviewForm(form) && isAttachmentMediaType(original.contentType);
  if (!isPreview) {
    return { ok: true, value: { original, servesOriginal: false } };
  }
  if (isServedUnread(budget, original)) {
    return { ok: true, value: { original, servesOriginal: true } };
  }

  let peeked;
  try {
    peeked = await readStreamHead(original.body, PREVIEW_HEADER_BYTES);
  } catch {
    return { ok: false, error: { kind: ThumbnailFailureKinds.UNREADABLE } };
  }
  const { width } = THUMBNAIL_BOXES[form];
  const servesOriginal = await isBestServedAsIs(peeked.head, width);
  const whole = { ...original, body: peeked.body };
  return { ok: true, value: { original: whole, servesOriginal } };
}
