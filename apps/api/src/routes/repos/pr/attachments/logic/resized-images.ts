import type { AttachmentAssetId, AttachmentThumbnail } from "contract";
import type { RepoId } from "persistence";
import { createTtlCache } from "../../../../ttl-cache";
import { RESIZED_IMAGE_TTL_MS, SHARED_RESIZE_WAIT_MS } from "../consts";
import {
  ThumbnailFailureKinds,
  type AttachmentBytes,
  type ResizedImages,
  type ResizedImagesLimits,
  type RunningResize,
  type ThumbnailResult,
  type ViewerDownload,
} from "../types";
import { isPreviewForm } from "./resize-image";

type ResizedBytes = Uint8Array<ArrayBuffer>;

type ResizeOriginal = (original: AttachmentBytes) => Promise<ThumbnailResult>;

const UNREADABLE: ThumbnailResult = {
  ok: false,
  error: { kind: ThumbnailFailureKinds.UNREADABLE },
};

/** One viewer's request for a copy other viewers may be asking for too. */
export interface SharedResize {
  readonly key: string;
  readonly form: AttachmentThumbnail;
  readonly original: AttachmentBytes;
  /** Fetches the original once more on this viewer's own access; undefined when GitHub refused or failed. */
  readonly readAgain: () => Promise<AttachmentBytes | undefined>;
  /** Ends when this viewer leaves or runs out of time. */
  readonly signal: AbortSignal;
  /** What `original` and `readAgain` download under. */
  readonly download: ViewerDownload;
}

/** One viewer's answer, and the original it was made from; undefined when another viewer's resize answered. */
export interface ViewerResize {
  readonly resized: ThumbnailResult;
  readonly original: AttachmentBytes | undefined;
}

export function createResizedImages({
  maxEntries,
  maxBytes,
}: ResizedImagesLimits): ResizedImages {
  const byteBudget = {
    maxBytes,
    measureBytes: (bytes: ResizedBytes) => bytes.byteLength,
  };
  return {
    cache: createTtlCache(maxEntries, byteBudget),
    inFlight: new Map(),
  };
}

/** GitHub never changes a pasted asset's bytes, so its id names them for good; the repository keeps two repositories' copies apart. */
export function buildResizedImageKey(
  repoId: RepoId,
  assetId: AttachmentAssetId,
  form: AttachmentThumbnail,
): string {
  return `${String(repoId)}:${assetId}:${form}`;
}

/** A body that already failed cannot be cancelled either; the shared copy does not need it. */
async function dropBody(original: AttachmentBytes | undefined): Promise<void> {
  await original?.body.cancel().catch(() => undefined);
}

/** The kept copy, for a viewer whose own fetch answered `original`, which is dropped unread. */
export async function takeKeptImage(
  images: ResizedImages,
  key: string,
  original: AttachmentBytes,
): Promise<ResizedBytes | undefined> {
  const kept = images.cache.get(key);
  if (kept !== undefined) {
    await dropBody(original);
  }
  return kept;
}

/** A failed download and a full queue say nothing about the image; a preview takes "busy" as its answer, because its viewer gets the original instead. */
function isAnswerForEveryViewer(
  form: AttachmentThumbnail,
  resized: ThumbnailResult,
): boolean {
  if (resized.ok) {
    return true;
  }
  if (resized.error.kind === ThumbnailFailureKinds.BUSY) {
    return isPreviewForm(form);
  }
  return resized.error.kind !== ThumbnailFailureKinds.UNREADABLE;
}

async function shareResult(
  images: ResizedImages,
  { key, form }: SharedResize,
  making: Promise<ViewerResize>,
): Promise<ThumbnailResult | undefined> {
  let resized;
  try {
    ({ resized } = await making);
  } catch {
    return undefined;
  }
  if (resized.ok) {
    images.cache.set(key, resized.value, Date.now() + RESIZED_IMAGE_TTL_MS);
  }
  return isAnswerForEveryViewer(form, resized) ? resized : undefined;
}

async function makeOwnResize(
  request: SharedResize,
  held: AttachmentBytes | undefined,
  resize: ResizeOriginal,
): Promise<ViewerResize> {
  const original = held ?? (await request.readAgain());
  if (original === undefined) {
    return { resized: UNREADABLE, original };
  }
  return { resized: await resize(original), original };
}

/** Runs this viewer's own resize and lets later requests for the key wait on it. */
function startResize(
  images: ResizedImages,
  request: SharedResize,
  held: AttachmentBytes | undefined,
  resize: ResizeOriginal,
): Promise<ViewerResize> {
  const { key, download } = request;
  const making = makeOwnResize(request, held, resize);
  const running = { download, result: shareResult(images, request, making) };
  images.inFlight.set(key, running);
  void running.result.finally(() => {
    if (images.inFlight.get(key) === running) {
      images.inFlight.delete(key);
    }
  });
  return making;
}

/** The running resize's result; undefined when it has none to share, took too long, or the waiting request ended. */
async function waitForResult(
  running: RunningResize,
  signal: AbortSignal,
): Promise<ThumbnailResult | undefined> {
  const gaveUp = Promise.withResolvers<undefined>();
  const giveUp = () => {
    gaveUp.resolve(undefined);
  };
  const timer = setTimeout(giveUp, SHARED_RESIZE_WAIT_MS);
  signal.addEventListener("abort", giveUp, { once: true });
  const letGo = running.download.hold();
  try {
    return await Promise.race([running.result, gaveUp.promise]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", giveUp);
    letGo();
  }
}

/** `held` is this viewer's original until it waits; a resize it already gave up on is not waited for twice. */
async function joinOrStart(
  images: ResizedImages,
  request: SharedResize,
  resize: ResizeOriginal,
  held?: AttachmentBytes,
  outwaited?: RunningResize,
): Promise<ViewerResize> {
  const { key, signal } = request;
  const kept = images.cache.get(key);
  if (kept !== undefined) {
    await dropBody(held);
    return { resized: { ok: true, value: kept }, original: undefined };
  }
  if (signal.aborted) {
    await dropBody(held);
    return { resized: UNREADABLE, original: undefined };
  }
  const running = images.inFlight.get(key);
  if (running === undefined || running === outwaited) {
    return startResize(images, request, held, resize);
  }

  const [shared] = await Promise.all([
    waitForResult(running, signal),
    dropBody(held),
  ]);
  return shared === undefined
    ? joinOrStart(images, request, resize, undefined, running)
    : { resized: shared, original: undefined };
}

/**
 * One resize per key at a time, its result kept only when it succeeds. The
 * caller fetched `original` on its own viewer's access; a caller that finds
 * the copy ready or already being made drops its body, so waiting holds no
 * download. When the resize it waits on ends without an answer for the image,
 * the waiting callers go on in arrival order: the first reads its original
 * again, on its own viewer's access, and the others wait on that one.
 */
export function resizeOnce(
  images: ResizedImages,
  request: SharedResize,
  resize: ResizeOriginal,
): Promise<ViewerResize> {
  return joinOrStart(images, request, resize, request.original);
}
