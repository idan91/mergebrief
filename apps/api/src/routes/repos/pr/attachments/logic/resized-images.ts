import type { AttachmentAssetId, AttachmentThumbnail } from "contract";
import type { RepoId } from "persistence";
import { createTtlCache } from "../../../../ttl-cache";
import { RESIZED_IMAGE_TTL_MS } from "../consts";
import type {
  AttachmentBytes,
  ResizedImages,
  ResizedImagesLimits,
  ThumbnailResult,
} from "../types";

type ResizedBytes = Uint8Array<ArrayBuffer>;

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

/**
 * One resize per key at a time, its result kept only when it succeeds. The
 * caller fetched `original` on its own viewer's access; a caller that finds
 * the copy ready or already being made drops its body and takes that one.
 */
export async function resizeOnce(
  images: ResizedImages,
  key: string,
  original: AttachmentBytes,
  resize: () => Promise<ThumbnailResult>,
): Promise<ThumbnailResult> {
  const stored = images.cache.get(key);
  if (stored !== undefined) {
    await dropBody(original);
    return { ok: true, value: stored };
  }
  const running = images.inFlight.get(key);
  if (running !== undefined) {
    await dropBody(original);
    return running;
  }

  const pending = resizeAndStore(images, key, resize);
  images.inFlight.set(key, pending);
  return pending;
}
