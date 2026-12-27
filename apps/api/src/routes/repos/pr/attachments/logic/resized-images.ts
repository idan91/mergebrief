import type { AttachmentAssetId, AttachmentThumbnail } from "contract";
import type { RepoId } from "persistence";
import { createTtlCache } from "../../../../ttl-cache";
import { RESIZED_IMAGE_TTL_MS } from "../consts";
import {
  ThumbnailFailureKinds,
  type AttachmentBytes,
  type ResizedImages,
  type ResizedImagesLimits,
  type ThumbnailResult,
} from "../types";
import { isPreviewForm } from "./resize-image";

type ResizedBytes = Uint8Array<ArrayBuffer>;

/** One viewer's request for a copy other viewers may be asking for too. */
export interface SharedResize {
  readonly key: string;
  readonly form: AttachmentThumbnail;
  readonly original: AttachmentBytes;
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
async function dropBody(original: AttachmentBytes): Promise<void> {
  await original.body.cancel().catch(() => undefined);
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

async function resizeAndStore(
  images: ResizedImages,
  key: string,
  resize: () => Promise<ThumbnailResult>,
): Promise<ThumbnailResult> {
  try {
    const resized = await resize();
    if (resized.ok) {
      images.cache.set(key, resized.value, Date.now() + RESIZED_IMAGE_TTL_MS);
    }
    return resized;
  } finally {
    images.inFlight.delete(key);
  }
}

/** A shared preview that found no turn leaves this viewer's own body whole, held by a reader meanwhile so fetch does not cancel it. */
async function joinPreview(
  original: AttachmentBytes,
  running: Promise<ThumbnailResult>,
): Promise<ThumbnailResult> {
  const waitingReader = original.body.getReader();
  let isBusy = false;
  try {
    const shared = await running;
    isBusy = !shared.ok && shared.error.kind === ThumbnailFailureKinds.BUSY;
    return shared;
  } finally {
    waitingReader.releaseLock();
    if (!isBusy) {
      await dropBody(original);
    }
  }
}

/**
 * One resize per key at a time, its result kept only when it succeeds. The
 * caller fetched `original` on its own viewer's access; a caller that finds
 * the copy ready or already being made takes that one and drops its body,
 * unless a preview is busy and the original is answered in its place.
 */
export async function resizeOnce(
  images: ResizedImages,
  { key, form, original }: SharedResize,
  resize: () => Promise<ThumbnailResult>,
): Promise<ThumbnailResult> {
  const kept = await takeKeptImage(images, key, original);
  if (kept !== undefined) {
    return { ok: true, value: kept };
  }
  const running = images.inFlight.get(key);
  if (running !== undefined && isPreviewForm(form)) {
    return joinPreview(original, running);
  }
  if (running !== undefined) {
    await dropBody(original);
    return running;
  }

  const pending = resizeAndStore(images, key, resize);
  images.inFlight.set(key, pending);
  return pending;
}
