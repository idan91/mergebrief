import { buildAddressMediaKey } from "brief-core/media";
import { describe, expect, it } from "vitest";

import {
  ATTACHMENT_ASSET_ID,
  ATTACHMENT_ASSET_URL,
  ATTACHMENT_SCOPE,
  COMMITTED_IMAGE_NORMALISED_URL,
  COMMITTED_IMAGE_URL,
  OUTSIDE_IMAGE_URL,
} from "@web/test/attachments";
import type { MediaLightboxHandle } from "../context";
import { readInlinePreviewSource, readLightboxMediaKey } from "./utils";

function stubLightbox(addresses: readonly string[]): MediaLightboxHandle {
  const keys = new Set(
    addresses.map((address) => buildAddressMediaKey(address)),
  );
  return { hasMedia: (key) => keys.has(key), openMedia: () => {} };
}

describe("readLightboxMediaKey", () => {
  it("matches any written form of an address by its normalised key", () => {
    const lightbox = stubLightbox([COMMITTED_IMAGE_NORMALISED_URL]);

    expect(readLightboxMediaKey(lightbox, COMMITTED_IMAGE_URL)).toBe(
      COMMITTED_IMAGE_NORMALISED_URL,
    );
  });

  it("gives no key outside the description or for an image not in the strip", () => {
    const lightbox = stubLightbox([COMMITTED_IMAGE_URL]);

    expect(
      readLightboxMediaKey(undefined, COMMITTED_IMAGE_URL),
    ).toBeUndefined();
    expect(
      readLightboxMediaKey(lightbox, "https://example.com/other.png"),
    ).toBeUndefined();
    expect(readLightboxMediaKey(lightbox, undefined)).toBeUndefined();
  });
});

describe("readInlinePreviewSource", () => {
  it("names the inline form of an image the proxy serves", () => {
    const preview = readInlinePreviewSource(
      ATTACHMENT_SCOPE,
      ATTACHMENT_ASSET_URL,
    );

    expect(preview).toContain(
      `/attachments/${ATTACHMENT_ASSET_ID}?thumbnail=inline`,
    );
  });

  it("names none without a scope, an address or a served host", () => {
    expect(
      readInlinePreviewSource(undefined, ATTACHMENT_ASSET_URL),
    ).toBeUndefined();
    expect(
      readInlinePreviewSource(ATTACHMENT_SCOPE, undefined),
    ).toBeUndefined();
    expect(
      readInlinePreviewSource(ATTACHMENT_SCOPE, OUTSIDE_IMAGE_URL),
    ).toBeUndefined();
  });
});
