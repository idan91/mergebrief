import { crc32, deflateSync } from "node:zlib";
import { AttachmentThumbnails, type AttachmentThumbnail } from "contract";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { resizeImage } from "./resize-image";
import { sniffImageMediaType } from "./sniff-image";

const RED = { r: 255, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };
const RASTER_FORMATS = ["png", "jpeg", "webp", "gif"] as const;
const EXIF_ROTATE_CLOCKWISE = 6;
/** 8000x8000 = 64 MP: under sharp's own default limit, over the thumbnail's 40 MP. */
const OVER_LIMIT_SIDE = 8000;
/** 6000x6000 = 36 MP: inside the thumbnail's limit. */
const UNDER_LIMIT_SIDE = 6000;
const PAST_SHARP_DEFAULT_SIDE = 20_000;
const NOT_WORTH_RESIZING = {
  ok: false,
  error: { kind: "not-worth-resizing" },
};

type RasterFormat = (typeof RASTER_FORMATS)[number];

async function makeImage(
  width: number,
  height: number,
  format: RasterFormat | "tiff" = "png",
): Promise<Uint8Array> {
  const image = sharp({
    create: { width, height, channels: 3, background: RED },
  });
  return image.toFormat(format).toBuffer();
}

/** Noise, so its PNG is as heavy as a photo's. */
async function makePhoto(width: number, height: number): Promise<Uint8Array> {
  const noise = { type: "gaussian", mean: 128, sigma: 20 } as const;
  return sharp({
    create: { width, height, channels: 3, background: RED, noise },
  })
    .png()
    .toBuffer();
}

/** One-pixel squares: next to nothing as a PNG, costly once resampled. */
async function makeCheckerboard(
  width: number,
  height: number,
): Promise<Uint8Array> {
  const pixels = Uint8Array.from({ length: width * height }, (_, index) => {
    const row = Math.floor(index / width);
    return (index + row) % 2 === 0 ? 0 : 255;
  });
  return sharp(pixels, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
}

async function readSize(
  bytes: Uint8Array,
): Promise<{ width?: number; height?: number }> {
  const { width, height } = await sharp(bytes).metadata();
  return { width, height };
}

async function resizeOrFail(
  bytes: Uint8Array,
  form: AttachmentThumbnail = AttachmentThumbnails.STRIP,
): Promise<Uint8Array> {
  const resized = await resizeImage(bytes, form);
  if (!resized.ok) {
    throw new Error(`resize failed: ${resized.error.kind}`);
  }
  return resized.value;
}

/** Two 20x40 frames, red then blue, stacked as one animated gif. */
async function makeAnimatedGif(): Promise<Uint8Array> {
  const frameBytes = 20 * 40 * 3;
  const pixels = new Uint8Array(frameBytes * 2);
  for (let offset = 0; offset < pixels.length; offset += 3) {
    const color = offset < frameBytes ? RED : BLUE;
    pixels.set([color.r, color.g, color.b], offset);
  }
  const raw = { width: 20, height: 80, channels: 3, pageHeight: 40 } as const;
  return sharp(pixels, { raw }).gif().toBuffer();
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crcInput = Buffer.concat([name, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput));
  return Buffer.concat([length, name, data, crc]);
}

/** A 68-byte PNG claiming a `side` x `side` RGB image: a decompression bomb's header, a few bytes of data. */
function makeBombPng(side: number): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const imageData = deflateSync(Buffer.alloc(16));
  const emptyData = Buffer.alloc(0);
  return Buffer.concat([
    signature,
    makePngChunk("IHDR", header),
    makePngChunk("IDAT", imageData),
    makePngChunk("IEND", emptyData),
  ]);
}

/** The animation chunk an animated PNG carries right after its 33-byte signature and header. */
function makeAnimatedPng(still: Uint8Array): Uint8Array {
  const headerEnd = 33;
  const frames = Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]);
  return Buffer.concat([
    still.subarray(0, headerEnd),
    makePngChunk("acTL", frames),
    still.subarray(headerEnd),
  ]);
}

describe("resizeImage", () => {
  it.each(RASTER_FORMATS)("turns a %s into a webp", async (format) => {
    const original = await makeImage(600, 300, format);

    const thumbnail = await resizeOrFail(original);

    expect(sniffImageMediaType(thumbnail)).toBe("image/webp");
  });

  it.each([
    [
      "svg",
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    ],
    ["bmp", new Uint8Array([0x42, 0x4d, 0x3a, 0, 0, 0, 0, 0, 0, 0, 0x36])],
    [
      "heic",
      new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypheic")]),
    ],
    ["text", new TextEncoder().encode("just some words, not an image")],
  ])("refuses %s before sharp reads it", async (_name, bytes) => {
    const resized = await resizeImage(bytes, AttachmentThumbnails.STRIP);

    expect(resized).toEqual({ ok: false, error: { kind: "not-a-raster" } });
  });

  it("refuses a tiff sharp could otherwise decode", async () => {
    const tiff = await makeImage(40, 40, "tiff");

    const resized = await resizeImage(tiff, AttachmentThumbnails.STRIP);

    expect(resized).toEqual({ ok: false, error: { kind: "not-a-raster" } });
  });

  it.each([
    [2000, 800, 390, 156],
    [3000, 200, 496, 33],
    [300, 1000, 47, 156],
  ])(
    "fits %ix%i inside 496x156",
    async (width, height, fitWidth, fitHeight) => {
      const original = await makeImage(width, height);

      const thumbnail = await resizeOrFail(original);

      expect(await readSize(thumbnail)).toEqual({
        width: fitWidth,
        height: fitHeight,
      });
    },
  );

  it("never enlarges an image already inside the box", async () => {
    const original = await makeImage(100, 50);

    const thumbnail = await resizeOrFail(original);

    expect(await readSize(thumbnail)).toEqual({ width: 100, height: 50 });
  });

  it("keeps only the first frame of an animated gif", async () => {
    const animated = await makeAnimatedGif();
    expect((await sharp(animated).metadata()).pages).toBe(2);

    const thumbnail = await resizeOrFail(animated);

    expect(await readSize(thumbnail)).toEqual({ width: 20, height: 40 });
    const { dominant } = await sharp(thumbnail).stats();
    expect(dominant.r).toBeGreaterThan(dominant.b);
  });

  it("strips the metadata and applies the orientation it carried", async () => {
    const original = await sharp({
      create: { width: 200, height: 100, channels: 3, background: RED },
    })
      .withExif({ IFD0: { Copyright: "private note" } })
      .withMetadata({ orientation: EXIF_ROTATE_CLOCKWISE })
      .jpeg()
      .toBuffer();

    const thumbnail = await resizeOrFail(original);

    const metadata = await sharp(thumbnail).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    expect({ width: metadata.width, height: metadata.height }).toEqual({
      width: 78,
      height: 156,
    });
  });

  it("fails an image whose bytes do not decode", async () => {
    const png = await makeImage(40, 40);
    const truncated = png.subarray(0, 24);

    const resized = await resizeImage(truncated, AttachmentThumbnails.STRIP);

    expect(resized.ok).toBe(false);
    expect(!resized.ok && resized.error.kind).toBe("undecodable");
  });

  it("refuses a header claiming 64 MP before any pixel is decoded", async () => {
    const resized = await resizeImage(
      makeBombPng(OVER_LIMIT_SIDE),
      AttachmentThumbnails.STRIP,
    );

    expect(resized).toEqual({ ok: false, error: { kind: "too-many-pixels" } });
  });

  it("refuses a header past sharp's own default pixel limit", async () => {
    const resized = await resizeImage(
      makeBombPng(PAST_SHARP_DEFAULT_SIDE),
      AttachmentThumbnails.STRIP,
    );

    expect(resized).toEqual({ ok: false, error: { kind: "too-many-pixels" } });
  });

  it("lets a 36 MP header through to the decoder", async () => {
    const resized = await resizeImage(
      makeBombPng(UNDER_LIMIT_SIDE),
      AttachmentThumbnails.STRIP,
    );

    expect(!resized.ok && resized.error.kind).toBe("undecodable");
  });

  describe("a preview form", () => {
    it.each([
      [AttachmentThumbnails.SUMMARY, 1600, 800],
      [AttachmentThumbnails.INLINE, 2560, 1280],
    ])("fits the width of the %s form alone", async (form, width, height) => {
      const original = await makePhoto(3000, 1500);

      const preview = await resizeOrFail(original, form);

      expect(await readSize(preview)).toEqual({ width, height });
      expect(preview.byteLength).toBeLessThan(original.byteLength);
    });

    it("keeps a tall image at the form's width", async () => {
      const original = await makePhoto(1700, 5100);

      const preview = await resizeOrFail(
        original,
        AttachmentThumbnails.SUMMARY,
      );

      expect(await readSize(preview)).toEqual({ width: 1600, height: 4800 });
    });

    it("refuses an image drawn no wider than the form", async () => {
      const rotated = await sharp(await makePhoto(3000, 1500))
        .withMetadata({ orientation: EXIF_ROTATE_CLOCKWISE })
        .jpeg()
        .toBuffer();

      const resized = await resizeImage(rotated, AttachmentThumbnails.SUMMARY);

      expect(resized).toEqual(NOT_WORTH_RESIZING);
    });

    it("refuses a webp no lighter than the original", async () => {
      const checkerboard = await makeCheckerboard(1700, 200);

      const resized = await resizeImage(
        checkerboard,
        AttachmentThumbnails.SUMMARY,
      );

      expect(resized).toEqual(NOT_WORTH_RESIZING);
    });

    it("refuses an animated png, which would stop moving", async () => {
      const resized = await resizeImage(
        makeAnimatedPng(await makePhoto(3000, 1500)),
        AttachmentThumbnails.SUMMARY,
      );

      expect(resized).toEqual(NOT_WORTH_RESIZING);
    });

    it("refuses a header claiming 400 MP before any pixel is decoded", async () => {
      const resized = await resizeImage(
        makeBombPng(PAST_SHARP_DEFAULT_SIDE),
        AttachmentThumbnails.INLINE,
      );

      expect(resized).toEqual({
        ok: false,
        error: { kind: "too-many-pixels" },
      });
    });

    it("fails a corrupt image wider than the form", async () => {
      const original = await makePhoto(3000, 1500);

      const resized = await resizeImage(
        original.subarray(0, original.byteLength / 2),
        AttachmentThumbnails.INLINE,
      );

      expect(!resized.ok && resized.error.kind).toBe("undecodable");
    });
  });
});
