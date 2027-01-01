import type { AttachmentAssetId } from "contract";
import { describe, expect, it } from "vitest";
import { readRenderedAssetId, resolveAttachmentSource } from "./resolve-source";

const ASSET_ID = "3e5dffc4-bd05-4a01-98e8-1c519ba4cf00" as AttachmentAssetId;
const SIGNED = `https://private-user-images.githubusercontent.com/1/2-${ASSET_ID}.png?jwt=abc`;
const PUBLIC = `https://github.com/user-attachments/assets/${ASSET_ID}`;

describe("resolveAttachmentSource", () => {
  it("picks the signed private image url carrying the asset id", () => {
    expect(
      resolveAttachmentSource(["https://x.test/a.png", SIGNED], ASSET_ID),
    ).toBe(SIGNED);
  });

  it("picks a signed private video url carrying the asset id", () => {
    for (const extension of ["mp4", "mov", "webm"]) {
      const video = SIGNED.replace(".png", `.${extension}`);
      expect(resolveAttachmentSource([video], ASSET_ID)).toBe(video);
    }
  });

  it("picks the bare asset url of a public repo", () => {
    expect(resolveAttachmentSource([PUBLIC], ASSET_ID)).toBe(PUBLIC);
  });

  it("picks the older per-repository asset url of a public repo", () => {
    const older = `https://github.com/acme/app/assets/12345/${ASSET_ID}`;

    expect(resolveAttachmentSource([older], ASSET_ID)).toBe(older);
  });

  it("ignores a github url that only contains the id, listed first", () => {
    const planted = `https://github.com/attacker/pub/raw/main/${ASSET_ID}.png`;

    expect(resolveAttachmentSource([planted, SIGNED], ASSET_ID)).toBe(SIGNED);
  });

  it("answers undefined when the asset is not in the pull request", () => {
    expect(
      resolveAttachmentSource(
        [PUBLIC],
        "96abe080-db23-4366-9eb8-32a76d148ae5" as AttachmentAssetId,
      ),
    ).toBeUndefined();
  });
});

describe("readRenderedAssetId", () => {
  it("reads the id of each address github renders an asset as", () => {
    const older = `https://github.com/acme/app/assets/12345/${ASSET_ID}`;

    for (const source of [SIGNED, PUBLIC, older]) {
      expect(readRenderedAssetId(source)).toBe(ASSET_ID);
    }
  });

  it("reads no id from any other address", () => {
    const others = [
      "not a url",
      PUBLIC.replace("https:", "http:"),
      PUBLIC.replace("github.com", "u:p@github.com"),
      PUBLIC.replace("github.com", "evil.test"),
      `https://camo.githubusercontent.com/x/${ASSET_ID}`,
      `https://github.com/attacker/pub/raw/main/${ASSET_ID}.png`,
      `${PUBLIC}?x=1`,
      `https://github.com/acme/app/assets/12345/${ASSET_ID}?x=1`,
      `https://github.com:8443/user-attachments/assets/${ASSET_ID}`,
      SIGNED.replace("/1/2-", "/x/2-"),
      SIGNED.replace(".png", ".html"),
      SIGNED.replace(".png", ".svg"),
      "https://github.com/user-attachments/assets/not-a-uuid",
    ];

    for (const source of others) {
      expect(readRenderedAssetId(source)).toBeUndefined();
    }
  });
});
