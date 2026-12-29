import {
  AttachmentThumbnails,
  isAttachmentAssetId,
  type AttachmentThumbnail,
} from "contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { brandRepoId } from "../../../../../../test/fixtures";
import { SHARED_RESIZE_WAIT_MS } from "../consts";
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
  type ViewerResize,
} from "./resized-images";
import { createViewerDownload } from "./viewer-download";

const KEY = "1:asset:strip";
const LIMITS = { maxEntries: 100, maxBytes: 1000 };
const BUSY: ThumbnailResult = {
  ok: false,
  error: { kind: ThumbnailFailureKinds.BUSY },
};

const UNREADABLE: ThumbnailResult = {
  ok: false,
  error: { kind: ThumbnailFailureKinds.UNREADABLE },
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

interface TrackedViewer {
  readonly request: SharedResize;
  readonly first: TrackedOriginal;
  /** What `readAgain` answers. */
  readonly again: TrackedOriginal;
  readonly readAgain: ReturnType<typeof vi.fn>;
  leave(): void;
}

function makeViewer(
  form: AttachmentThumbnail = AttachmentThumbnails.STRIP,
  key = KEY,
): TrackedViewer {
  const first = trackOriginal();
  const again = trackOriginal();
  const readAgain = vi.fn(
    async (): Promise<AttachmentBytes | undefined> => again.original,
  );
  const client = new AbortController();
  const { signal } = client;
  const download = createViewerDownload(signal, new AbortController().signal);
  const { original } = first;
  return {
    request: { key, form, original, readAgain, signal, download },
    first,
    again,
    readAgain,
    leave: () => {
      client.abort();
    },
  };
}

function makeResized(byteLength: number): ThumbnailResult {
  return { ok: true, value: new Uint8Array(byteLength) };
}

function readResults(answers: readonly ViewerResize[]): ThumbnailResult[] {
  return answers.map(({ resized }) => resized);
}

async function storeImage(
  images: ResizedImages,
  key: string,
  byteLength: number,
): Promise<void> {
  const { request } = makeViewer(AttachmentThumbnails.STRIP, key);
  await resizeOnce(images, request, async () => makeResized(byteLength));
}

describe("resizeOnce", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(Object.values(AttachmentThumbnails))(
    "resizes once for every %s viewer waiting on one key",
    async (form) => {
      const images = createResizedImages(LIMITS);
      const viewers = Array.from({ length: 10 }, () => makeViewer(form));
      const resize = vi.fn(async () => makeResized(8));

      const answers = await Promise.all(
        viewers.map(({ request }) => resizeOnce(images, request, resize)),
      );

      expect(resize).toHaveBeenCalledTimes(1);
      expect(readResults(answers)).toEqual(viewers.map(() => makeResized(8)));
      const dropped = viewers.map(({ first }) => first.isDropped());
      expect(dropped).toEqual([
        false,
        ...Array.from({ length: 9 }, () => true),
      ]);
      expect(images.inFlight.size).toBe(0);
    },
  );

  it.each([
    ThumbnailFailureKinds.NOT_A_RASTER,
    ThumbnailFailureKinds.TOO_MANY_PIXELS,
    ThumbnailFailureKinds.NOT_WORTH_RESIZING,
    ThumbnailFailureKinds.TOO_LARGE,
  ])("shares a refusal of the image itself: %s", async (kind) => {
    const images = createResizedImages(LIMITS);
    const viewers = [makeViewer(), makeViewer()];
    const refused: ThumbnailResult = { ok: false, error: { kind } };
    const resize = vi.fn(async () => refused);

    const answers = await Promise.all(
      viewers.map(({ request }) => resizeOnce(images, request, resize)),
    );

    expect(readResults(answers)).toEqual([refused, refused]);
    expect(resize).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an unreadable download", async () => UNREADABLE],
    ["a full queue", async () => BUSY],
    [
      "a thrown error",
      async () => {
        throw new Error("resize broke");
      },
    ],
  ])(
    "goes on from the next viewer's own read after %s",
    async (_name, fail: () => Promise<ThumbnailResult>) => {
      const images = createResizedImages(LIMITS);
      const [leader, next, last] = [makeViewer(), makeViewer(), makeViewer()];
      const resize = vi
        .fn(async (_original: AttachmentBytes) => makeResized(8))
        .mockImplementationOnce(fail);

      const failing = resizeOnce(images, leader.request, resize).catch(
        () => undefined,
      );
      const answers = await Promise.all([
        resizeOnce(images, next.request, resize),
        resizeOnce(images, last.request, resize),
      ]);
      await failing;

      expect(readResults(answers)).toEqual([makeResized(8), makeResized(8)]);
      expect(resize.mock.calls).toEqual([
        [leader.first.original],
        [next.again.original],
      ]);
      expect(last.readAgain).not.toHaveBeenCalled();
      expect(images.inFlight.size).toBe(0);
    },
  );

  it("fails only the viewer whose second read is refused", async () => {
    const images = createResizedImages(LIMITS);
    const [leader, refused, last] = [makeViewer(), makeViewer(), makeViewer()];
    refused.readAgain.mockResolvedValue(undefined);
    const resize = vi
      .fn(async () => makeResized(8))
      .mockResolvedValueOnce(UNREADABLE);

    const answers = await Promise.all(
      [leader, refused, last].map(({ request }) =>
        resizeOnce(images, request, resize),
      ),
    );

    expect(readResults(answers)).toEqual([
      UNREADABLE,
      UNREADABLE,
      makeResized(8),
    ]);
  });

  it("answers a busy preview at once, its leader's original still whole", async () => {
    const images = createResizedImages(LIMITS);
    const leader = makeViewer(AttachmentThumbnails.INLINE);
    const waiting = makeViewer(AttachmentThumbnails.INLINE);
    const resize = vi.fn(async () => BUSY);

    const answers = await Promise.all([
      resizeOnce(images, leader.request, resize),
      resizeOnce(images, waiting.request, resize),
    ]);

    expect(answers).toEqual([
      { resized: BUSY, original: leader.first.original },
      { resized: BUSY, original: undefined },
    ]);
    expect(resize).toHaveBeenCalledTimes(1);
    expect(leader.first.isDropped()).toBe(false);
    expect(waiting.first.isDropped()).toBe(true);
  });

  it("stops waiting on a stalled resize and shares the next one", async () => {
    vi.useFakeTimers();
    const images = createResizedImages(LIMITS);
    const [stalled, next, last] = [makeViewer(), makeViewer(), makeViewer()];
    const never = Promise.withResolvers<ThumbnailResult>();
    const resize = vi
      .fn(async () => makeResized(8))
      .mockReturnValueOnce(never.promise);

    void resizeOnce(images, stalled.request, resize);
    const waiting = Promise.all([
      resizeOnce(images, next.request, resize),
      resizeOnce(images, last.request, resize),
    ]);
    await vi.advanceTimersByTimeAsync(SHARED_RESIZE_WAIT_MS);

    expect(readResults(await waiting)).toEqual([
      makeResized(8),
      makeResized(8),
    ]);
    expect(resize).toHaveBeenCalledTimes(2);
    expect(images.inFlight.size).toBe(0);
  });

  it("ends the download once its viewer and the last waiting one left", async () => {
    const images = createResizedImages(LIMITS);
    const [leader, waiting] = [makeViewer(), makeViewer()];
    const { signal } = leader.request.download;
    const resize = vi.fn(
      () =>
        new Promise<ThumbnailResult>((resolve) => {
          signal.addEventListener("abort", () => {
            resolve(UNREADABLE);
          });
        }),
    );

    const leading = resizeOnce(images, leader.request, resize);
    const second = resizeOnce(images, waiting.request, resize);
    leader.leave();
    const isEndedWhileWaitedOn = signal.aborted;
    waiting.leave();
    const answers = await Promise.all([leading, second]);

    expect(isEndedWhileWaitedOn).toBe(false);
    expect(signal.aborted).toBe(true);
    expect(readResults(answers)).toEqual([UNREADABLE, UNREADABLE]);
    expect(resize).toHaveBeenCalledTimes(1);
    expect(waiting.readAgain).not.toHaveBeenCalled();
  });

  it("answers a later caller from the kept copy", async () => {
    const images = createResizedImages(LIMITS);
    await storeImage(images, KEY, 8);
    const later = makeViewer();
    const resize = vi.fn(async () => makeResized(8));

    const { resized } = await resizeOnce(images, later.request, resize);

    expect(resized).toEqual(makeResized(8));
    expect(resize).not.toHaveBeenCalled();
    expect(later.first.isDropped()).toBe(true);
  });

  it("keeps no failure, returned or thrown", async () => {
    const images = createResizedImages(LIMITS);

    const refused = await resizeOnce(
      images,
      makeViewer().request,
      async () => BUSY,
    );
    const thrown = resizeOnce(images, makeViewer().request, async () => {
      throw new Error("resize broke");
    });

    expect(refused.resized).toEqual(BUSY);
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
