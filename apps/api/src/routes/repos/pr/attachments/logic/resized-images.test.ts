import { AttachmentThumbnails, isAttachmentAssetId } from "contract";
import { describe, expect, it, vi } from "vitest";
import { brandRepoId } from "../../../../../../test/fixtures";
import {
  ThumbnailFailureKinds,
  type AttachmentBytes,
  type ResizedImages,
  type ThumbnailResult,
} from "../types";
import {
  buildResizedImageKey,
  createResizedImages,
  resizeOnce,
  type SharedResize,
} from "./resized-images";

const KEY = "1:asset:strip";
const LIMITS = { maxEntries: 100, maxBytes: 1000 };
const BUSY: ThumbnailResult = {
  ok: false,
  error: { kind: ThumbnailFailureKinds.BUSY },
};

interface TrackedOriginal {
  readonly original: AttachmentBytes;
  isDropped(): boolean;
}

function trackOriginal(): TrackedOriginal {
  let dropped = false;
  const body = new ReadableStream<Uint8Array>({
    cancel() {
      dropped = true;
    },
  });
  const original = { body, contentType: "image/png" };
  return { original, isDropped: () => dropped };
}

function stripOf(original: AttachmentBytes, key = KEY): SharedResize {
  return { key, form: AttachmentThumbnails.STRIP, original };
}

function previewOf(original: AttachmentBytes): SharedResize {
  return { key: KEY, form: AttachmentThumbnails.INLINE, original };
}

function makeResized(byteLength: number): ThumbnailResult {
  return { ok: true, value: new Uint8Array(byteLength) };
}

async function storeImage(
  images: ResizedImages,
  key: string,
  byteLength: number,
): Promise<void> {
  const { original } = trackOriginal();
  await resizeOnce(images, stripOf(original, key), async () =>
    makeResized(byteLength),
  );
}

describe("resizeOnce", () => {
  it("resizes once for every caller waiting on one key", async () => {
    const images = createResizedImages(LIMITS);
    const originals = Array.from({ length: 10 }, trackOriginal);
    const resize = vi.fn(async () => makeResized(8));

    const results = await Promise.all(
      originals.map(({ original }) =>
        resizeOnce(images, stripOf(original), resize),
      ),
    );

    expect(resize).toHaveBeenCalledTimes(1);
    expect(results).toEqual(originals.map(() => makeResized(8)));
    const dropped = originals.map((tracked) => tracked.isDropped());
    expect(dropped).toEqual([false, ...Array.from({ length: 9 }, () => true)]);
    expect(images.inFlight.size).toBe(0);
  });

  it.each([
    ["keeps every waiting preview's original when busy", BUSY, false],
    ["drops a waiting preview's original once resized", makeResized(8), true],
  ])("%s", async (_name, outcome, dropsWaiting) => {
    const images = createResizedImages(LIMITS);
    const leader = trackOriginal();
    const waiting = trackOriginal();
    const resize = vi.fn(async () => outcome);

    const results = await Promise.all([
      resizeOnce(images, previewOf(leader.original), resize),
      resizeOnce(images, previewOf(waiting.original), resize),
    ]);

    expect(results).toEqual([outcome, outcome]);
    expect(resize).toHaveBeenCalledTimes(1);
    expect(waiting.isDropped()).toBe(dropsWaiting);
    expect(waiting.original.body.locked).toBe(false);
  });

  it("answers a later caller from the kept copy", async () => {
    const images = createResizedImages(LIMITS);
    await storeImage(images, KEY, 8);
    const later = trackOriginal();
    const resize = vi.fn(async () => makeResized(8));

    const resized = await resizeOnce(images, stripOf(later.original), resize);

    expect(resized).toEqual(makeResized(8));
    expect(resize).not.toHaveBeenCalled();
    expect(later.isDropped()).toBe(true);
  });

  it("keeps no failure, returned or thrown", async () => {
    const images = createResizedImages(LIMITS);
    const { original } = trackOriginal();

    const refused = await resizeOnce(
      images,
      stripOf(original),
      async () => BUSY,
    );
    const thrown = resizeOnce(images, stripOf(original), async () => {
      throw new Error("resize broke");
    });

    expect(refused).toEqual(BUSY);
    await expect(thrown).rejects.toThrow("resize broke");
    expect(images.cache.get(KEY)).toBeUndefined();
    expect(images.inFlight.size).toBe(0);
  });

  it("holds its byte cap whatever is stored", async () => {
    const images = createResizedImages(LIMITS);
    const keys = Array.from({ length: 50 }, (_, index) => `1:${index}:strip`);

    for (const key of keys) {
      await storeImage(images, key, 90);
      const kept = keys.flatMap((stored) => images.cache.get(stored) ?? []);
      const keptBytes = kept.reduce((sum, bytes) => sum + bytes.byteLength, 0);
      expect(keptBytes).toBeLessThanOrEqual(LIMITS.maxBytes);
    }

    const keptKeys = keys.filter((key) => images.cache.get(key) !== undefined);
    expect(keptKeys).toEqual(keys.slice(-11));
  });
});

describe("buildResizedImageKey", () => {
  it("differs by repository, asset and form", () => {
    const assetIds = [
      "3e5dffc4-bd05-4a01-98e8-1c519ba4cf00",
      "3e5dffc4-bd05-4a01-98e8-1c519ba4cf01",
    ].filter((id) => isAttachmentAssetId(id));
    const repoIds = [brandRepoId(1n), brandRepoId(11n)];
    const forms = Object.values(AttachmentThumbnails);

    const keys = repoIds.flatMap((repoId) =>
      assetIds.flatMap((assetId) =>
        forms.map((form) => buildResizedImageKey(repoId, assetId, form)),
      ),
    );

    expect(keys).toHaveLength(12);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
