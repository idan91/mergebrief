import { AttachmentThumbnails, type AttachmentThumbnail } from "contract";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  MAX_WAITING_RESIZES,
  PREVIEW_TURN_LIMITS,
  PREVIEW_MIN_SOURCE_BYTES,
  RESIZE_TURN_WAIT_MS,
  THUMBNAIL_SOURCE_MAX_BYTES,
} from "../consts";
import type { AttachmentBytes, MediaStreamBudget } from "../types";
import { planThumbnail } from "./plan-thumbnail";
import { createResizeTurns } from "./resize-turns";
import { createResizedImages } from "./resized-images";
import { createStreamPermits } from "./stream-permits";

const BUDGET: MediaStreamBudget = {
  maxFileBytes: 100 * 1024 * 1024,
  permits: createStreamPermits(1),
  resizeTurns: createResizeTurns(
    1,
    RESIZE_TURN_WAIT_MS,
    MAX_WAITING_RESIZES,
    PREVIEW_TURN_LIMITS,
  ),
  resizedImages: createResizedImages({ maxEntries: 1, maxBytes: 1 }),
};
const HEAVY_BYTES = PREVIEW_MIN_SOURCE_BYTES + 1;

async function makeImage(
  width: number,
  format: "png" | "jpeg" = "png",
): Promise<Uint8Array> {
  return sharp({
    create: { width, height: 40, channels: 3, background: "#3366ff" },
  })
    .toFormat(format)
    .toBuffer();
}

interface OriginalInput {
  readonly contentType?: string;
  readonly total?: number;
}

function makeOriginal(
  bytes: Uint8Array,
  { contentType = "image/png", total }: OriginalInput = {},
): AttachmentBytes {
  const body = new Blob([Buffer.from(bytes)]).stream();
  if (total === undefined) {
    return { body, contentType };
  }
  return { body, contentType, extent: { first: 0, last: total - 1, total } };
}

async function readServesOriginal(
  original: AttachmentBytes,
  form: AttachmentThumbnail = AttachmentThumbnails.SUMMARY,
): Promise<boolean> {
  const planned = await planThumbnail(BUDGET, original, form);
  if (!planned.ok) {
    throw new Error(`not planned: ${planned.error.kind}`);
  }
  return planned.value.servesOriginal;
}

describe("planThumbnail", () => {
  it.each(["image/gif", "image/webp"])(
    "serves a %s as it is without reading it",
    async (contentType) => {
      const original = makeOriginal(new Uint8Array([1, 2, 3]), { contentType });

      const planned = await planThumbnail(
        BUDGET,
        original,
        AttachmentThumbnails.INLINE,
      );

      expect(planned).toEqual({
        ok: true,
        value: { original, servesOriginal: true },
      });
      expect(original.body.locked).toBe(false);
    },
  );

  it.each([
    ["light", PREVIEW_MIN_SOURCE_BYTES],
    ["past the resize bound", THUMBNAIL_SOURCE_MAX_BYTES + 1],
  ])("serves a %s original as it is", async (_name, total) => {
    const wide = await makeImage(3000);

    expect(await readServesOriginal(makeOriginal(wide, { total }))).toBe(true);
  });

  it.each([
    [AttachmentThumbnails.SUMMARY, 1600, true],
    [AttachmentThumbnails.SUMMARY, 1601, false],
    [AttachmentThumbnails.INLINE, 2560, true],
    [AttachmentThumbnails.INLINE, 2561, false],
  ])(
    "judges the %s form of a %i wide image: original %s",
    async (form, width, servesOriginal) => {
      const png = makeOriginal(await makeImage(width), { total: HEAVY_BYTES });
      const jpeg = makeOriginal(await makeImage(width, "jpeg"), {
        contentType: "image/jpeg",
      });

      expect(await readServesOriginal(png, form)).toBe(servesOriginal);
      expect(await readServesOriginal(jpeg, form)).toBe(servesOriginal);
    },
  );

  it("serves bytes that are not the image their type names as they are", async () => {
    const svg = new TextEncoder().encode("<svg xmlns='x'/>");

    expect(await readServesOriginal(makeOriginal(svg))).toBe(true);
  });

  it("hands on every byte of an original it looked into", async () => {
    const png = await makeImage(3000);

    const planned = await planThumbnail(
      BUDGET,
      makeOriginal(png),
      AttachmentThumbnails.INLINE,
    );

    const body = planned.ok ? planned.value.original.body : undefined;
    const served = new Uint8Array(await new Response(body).arrayBuffer());
    expect(Buffer.from(served).equals(png)).toBe(true);
  });

  it("never serves the original for a strip tile", async () => {
    const original = makeOriginal(new Uint8Array([1]), {
      contentType: "image/gif",
    });

    expect(await readServesOriginal(original, AttachmentThumbnails.STRIP)).toBe(
      false,
    );
  });

  it("fails an original whose body breaks", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("cut"));
      },
    });

    const planned = await planThumbnail(
      BUDGET,
      { body, contentType: "image/png" },
      AttachmentThumbnails.INLINE,
    );

    expect(planned).toEqual({ ok: false, error: { kind: "unreadable" } });
  });
});
