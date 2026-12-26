import type { AttachmentThumbnail } from "contract";
import type { Result } from "types/utils";
import { BODY_TOO_LARGE, readStreamWithinLimit } from "../../../../read-body";
import { THUMBNAIL_SOURCE_MAX_BYTES } from "../consts";
import { isAttachmentMediaType } from "./media-type";
import { isPreviewForm, resizeImage } from "./resize-image";
import {
  ThumbnailFailureKinds,
  type AttachmentBytes,
  type MediaStreamBudget,
  type ResizeTurn,
  type ThumbnailFailure,
} from "../types";

type ThumbnailResult = Result<Uint8Array<ArrayBuffer>, ThumbnailFailure>;

export type ThumbnailRefusalKind = Exclude<
  ThumbnailFailure["kind"],
  typeof ThumbnailFailureKinds.UNDECODABLE
>;

export interface ThumbnailRender {
  readonly form: AttachmentThumbnail;
  readonly signal: AbortSignal;
}

function refuse(kind: ThumbnailRefusalKind): ThumbnailResult {
  return { ok: false, error: { kind } };
}

async function readAndResize(
  original: AttachmentBytes,
  maxSourceBytes: number,
  form: AttachmentThumbnail,
): Promise<ThumbnailResult> {
  let read;
  try {
    read = await readStreamWithinLimit(original.body, maxSourceBytes);
  } catch {
    return refuse(ThumbnailFailureKinds.UNREADABLE);
  }
  if (!read.ok && read.error === BODY_TOO_LARGE) {
    return refuse(ThumbnailFailureKinds.TOO_LARGE);
  }
  if (!read.ok) {
    return refuse(ThumbnailFailureKinds.UNREADABLE);
  }
  return resizeImage(read.value, form);
}

/** The largest original a resize buffers under this budget. */
export function readMaxSourceBytes(budget: MediaStreamBudget): number {
  return Math.min(budget.maxFileBytes, THUMBNAIL_SOURCE_MAX_BYTES);
}

/** What refuses the original from its type and named size alone, before a byte is read; undefined when nothing does. */
export function findThumbnailRefusal(
  budget: MediaStreamBudget,
  original: AttachmentBytes,
): ThumbnailRefusalKind | undefined {
  if (!isAttachmentMediaType(original.contentType)) {
    return ThumbnailFailureKinds.NOT_A_RASTER;
  }
  const namedTotal = original.extent?.total ?? 0;
  if (namedTotal > readMaxSourceBytes(budget)) {
    return ThumbnailFailureKinds.TOO_LARGE;
  }
  return undefined;
}

function waitForFormTurn(
  { resizeTurns }: MediaStreamBudget,
  { form, signal }: ThumbnailRender,
): Promise<ResizeTurn | undefined> {
  return isPreviewForm(form)
    ? resizeTurns.waitForSpareTurn(signal)
    : resizeTurns.waitForTurn(signal);
}

/**
 * The asked form of an original the read already fetched, whole and
 * without a stream permit. A raster under the bound waits for one of the
 * process's resize turns before its body is buffered, so at most that many
 * originals sit in memory at once. Every refusal cancels the body, but for a
 * busy preview's: the caller answers that original instead.
 */
export async function renderThumbnail(
  budget: MediaStreamBudget,
  original: AttachmentBytes,
  render: ThumbnailRender,
): Promise<ThumbnailResult> {
  const refusal = findThumbnailRefusal(budget, original);
  if (refusal !== undefined) {
    await original.body.cancel();
    return refuse(refusal);
  }
  const maxSourceBytes = readMaxSourceBytes(budget);

  // Fetch cancels a body no reader holds once its Response is garbage collected.
  const waitingReader = original.body.getReader();
  const turn = await waitForFormTurn(budget, render);
  waitingReader.releaseLock();
  if (turn === undefined) {
    if (!isPreviewForm(render.form)) {
      await original.body.cancel();
    }
    return refuse(ThumbnailFailureKinds.BUSY);
  }
  try {
    return await readAndResize(original, maxSourceBytes, render.form);
  } finally {
    turn.release();
  }
}
