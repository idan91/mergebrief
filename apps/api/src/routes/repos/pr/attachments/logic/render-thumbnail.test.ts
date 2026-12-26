import { setTimeout as wait } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { AttachmentThumbnails } from "contract";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeNeverAbortingSignal } from "../../../../../../test/signals";
import {
  MAX_WAITING_RESIZES,
  PREVIEW_TURN_LIMITS,
  RESIZE_TURN_WAIT_MS,
  THUMBNAIL_SOURCE_MAX_BYTES,
} from "../consts";
import { createResizeTurns } from "./resize-turns";
import { createResizedImages } from "./resized-images";
import { sniffImageMediaType } from "./sniff-image";
import { createStreamPermits } from "./stream-permits";
import { renderThumbnail, type ThumbnailRender } from "./render-thumbnail";
import type { AttachmentBytes, MediaStreamBudget } from "../types";

const MIB = 1024 * 1024;
const MEDIA_MAX_BYTES = 100 * MIB;

interface TrackedBody {
  readonly body: ReadableStream<Uint8Array>;
  isCancelled(): boolean;
}

function makeBudget(maxFileBytes = MEDIA_MAX_BYTES): MediaStreamBudget {
  return {
    maxFileBytes,
    permits: createStreamPermits(1),
    resizeTurns: createResizeTurns(
      1,
      RESIZE_TURN_WAIT_MS,
      MAX_WAITING_RESIZES,
      PREVIEW_TURN_LIMITS,
    ),
    resizedImages: createResizedImages({ maxEntries: 1, maxBytes: 1 }),
  };
}

/** One chunk, then the stream stays open unless `ends`, as a slow upstream would. */
function trackBody(bytes: Uint8Array, ends = true): TrackedBody {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      if (ends) {
        controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  return { body, isCancelled: () => cancelled };
}

function makeOriginal(
  body: ReadableStream<Uint8Array>,
  contentType = "image/png",
  total?: number,
): AttachmentBytes {
  if (total === undefined) {
    return { body, contentType };
  }
  return { body, contentType, extent: { first: 0, last: total - 1, total } };
}

async function makePng(width = 800, height = 400): Promise<Uint8Array> {
  return sharp({
    create: { width, height, channels: 3, background: "#3366ff" },
  })
    .png()
    .toBuffer();
}

/** The body alone, as the attachment reads hand it on: nothing keeps its Response. */
async function fetchBody(png: Uint8Array): Promise<ReadableStream<Uint8Array>> {
  const encoded = Buffer.from(png).toString("base64");
  const response = await fetch(`data:image/png;base64,${encoded}`);
  if (response.body === null) {
    throw new Error("the fetched image has no body");
  }
  return response.body;
}

function makeStripRender(): ThumbnailRender {
  return {
    form: AttachmentThumbnails.STRIP,
    signal: makeNeverAbortingSignal(),
  };
}

async function collectGarbage(): Promise<void> {
  setFlagsFromString("--expose-gc");
  const collect: unknown = runInNewContext("gc");
  if (typeof collect !== "function") {
    throw new Error("this runtime cannot force a collection");
  }
  // The first turn lets the fetch's own references go, the second runs the cleanup.
  await wait(20);
  collect();
  await wait(20);
}

describe("renderThumbnail", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers a webp thumbnail and frees its turn", async () => {
    const budget = makeBudget();
    const { body } = trackBody(await makePng());

    const rendered = await renderThumbnail(
      budget,
      makeOriginal(body),
      makeStripRender(),
    );

    expect(rendered.ok && sniffImageMediaType(rendered.value)).toBe(
      "image/webp",
    );
    expect(budget.resizeTurns.countRunning()).toBe(0);
  });

  it.each(["video/mp4", "image/svg+xml"])(
    "refuses a %s original without reading it",
    async (contentType) => {
      const tracked = trackBody(new Uint8Array([1, 2, 3]));

      const rendered = await renderThumbnail(
        makeBudget(),
        makeOriginal(tracked.body, contentType),
        makeStripRender(),
      );

      expect(rendered).toEqual({ ok: false, error: { kind: "not-a-raster" } });
      expect(tracked.isCancelled()).toBe(true);
    },
  );

  it("refuses an original whose named size passes the bound", async () => {
    const tracked = trackBody(new Uint8Array([1]));
    const total = THUMBNAIL_SOURCE_MAX_BYTES + 1;

    const rendered = await renderThumbnail(
      makeBudget(),
      makeOriginal(tracked.body, "image/png", total),
      makeStripRender(),
    );

    expect(rendered).toEqual({ ok: false, error: { kind: "too-large" } });
    expect(tracked.isCancelled()).toBe(true);
  });

  it("holds the bound to the media cap when the cap is lower", async () => {
    const png = await makePng();
    const tracked = trackBody(png);

    const rendered = await renderThumbnail(
      makeBudget(png.byteLength - 1),
      makeOriginal(tracked.body),
      makeStripRender(),
    );

    expect(rendered).toEqual({ ok: false, error: { kind: "too-large" } });
  });

  it("stops reading an unsized original once it passes the bound", async () => {
    const png = await makePng();
    const tracked = trackBody(png, false);

    const rendered = await renderThumbnail(
      makeBudget(png.byteLength - 1),
      makeOriginal(tracked.body, "image/png"),
      makeStripRender(),
    );

    expect(rendered).toEqual({ ok: false, error: { kind: "too-large" } });
    expect(tracked.isCancelled()).toBe(true);
  });

  it("answers busy when no turn frees within ten seconds", async () => {
    vi.useFakeTimers();
    const budget = makeBudget();
    const held = await budget.resizeTurns.waitForTurn(
      makeNeverAbortingSignal(),
    );
    const tracked = trackBody(new Uint8Array([1]));

    const rendered = renderThumbnail(
      budget,
      makeOriginal(tracked.body),
      makeStripRender(),
    );
    await vi.advanceTimersByTimeAsync(RESIZE_TURN_WAIT_MS);

    expect(await rendered).toEqual({ ok: false, error: { kind: "busy" } });
    expect(tracked.isCancelled()).toBe(true);
    held?.release();
  });

  it("leaves a busy preview's original whole for the caller to answer", async () => {
    vi.useFakeTimers();
    const budget = makeBudget();
    const held = await budget.resizeTurns.waitForTurn(
      makeNeverAbortingSignal(),
    );
    const bytes = new Uint8Array([1, 2, 3]);
    const { body } = trackBody(bytes);

    const rendered = renderThumbnail(budget, makeOriginal(body), {
      form: AttachmentThumbnails.INLINE,
      signal: makeNeverAbortingSignal(),
    });
    await vi.advanceTimersByTimeAsync(PREVIEW_TURN_LIMITS.maxWaitMs);

    expect(await rendered).toEqual({ ok: false, error: { kind: "busy" } });
    const served = await new Response(body).arrayBuffer();
    expect(new Uint8Array(served)).toEqual(bytes);
    held?.release();
  });

  it("reads an original whose response was collected while it waited", async () => {
    const budget = makeBudget();
    const held = await budget.resizeTurns.waitForTurn(
      makeNeverAbortingSignal(),
    );
    const body = await fetchBody(await makePng());

    const rendered = renderThumbnail(
      budget,
      makeOriginal(body),
      makeStripRender(),
    );
    await collectGarbage();
    held?.release();

    expect(await rendered).toMatchObject({ ok: true });
  });

  it("fails an original that is no image and frees its turn", async () => {
    const budget = makeBudget();
    const { body } = trackBody(new TextEncoder().encode("<html></html>"));

    const rendered = await renderThumbnail(
      budget,
      makeOriginal(body),
      makeStripRender(),
    );

    expect(rendered).toEqual({ ok: false, error: { kind: "not-a-raster" } });
    expect(budget.resizeTurns.countRunning()).toBe(0);
  });

  it("fails an original whose upstream body breaks", async () => {
    const budget = makeBudget();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("socket hang up"));
      },
    });

    const rendered = await renderThumbnail(
      budget,
      makeOriginal(body),
      makeStripRender(),
    );

    expect(rendered).toEqual({ ok: false, error: { kind: "unreadable" } });
    expect(budget.resizeTurns.countRunning()).toBe(0);
  });
});
