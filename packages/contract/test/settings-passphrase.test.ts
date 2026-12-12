// The host passphrase on the wire: base64url of its UTF-8, in one header,
// decoded back exactly or not at all.
import { describe, expect, it } from "vitest";
import {
  SETTINGS_PASSPHRASE_HEADER,
  SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH,
  SETTINGS_PASSPHRASE_MAX_LENGTH,
  decodeSettingsPassphrase,
  encodeSettingsPassphrase,
} from "../src/index";

describe("the settings passphrase header", () => {
  it("names one lower-case header", () => {
    expect(SETTINGS_PASSPHRASE_HEADER).toBe("mergebrief-settings-passphrase");
  });

  it.each(["correct horse", "pässwörd 🔑", " spaced ", "a+b/c=="])(
    "decodes what it encodes: %s",
    (passphrase) => {
      const encoded = encodeSettingsPassphrase(passphrase);

      expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(decodeSettingsPassphrase(encoded)).toBe(passphrase);
    },
  );

  it.each([undefined, "", "not base64!", "a", "%%%%", "abc="])(
    "reads no passphrase from %p",
    (header) => {
      expect(decodeSettingsPassphrase(header)).toBeUndefined();
    },
  );

  it("reads no passphrase from bytes that are not UTF-8", () => {
    const invalidUtf8 = Buffer.from([0xff, 0xfe, 0xfd]).toString("base64url");

    expect(decodeSettingsPassphrase(invalidUtf8)).toBeUndefined();
  });

  it("reads no passphrase from a header longer than the bound", () => {
    const overLong = "a".repeat(SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH + 4);

    expect(decodeSettingsPassphrase(overLong)).toBeUndefined();
  });

  it("reads a header exactly at the bound", () => {
    const bytesAtBound = (SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH / 4) * 3;
    const passphrase = "x".repeat(bytesAtBound);
    const atBound = encodeSettingsPassphrase(passphrase);

    expect(atBound).toHaveLength(SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH);
    expect(decodeSettingsPassphrase(atBound)).toBe(passphrase);
  });
});

describe("the longest settings passphrase", () => {
  it("is 256 UTF-16 units", () => {
    expect(SETTINGS_PASSPHRASE_MAX_LENGTH).toBe(256);
  });

  it.each([
    ["three-byte units", "€"],
    ["surrogate pairs", "🔑"],
    ["one-byte units", "a"],
  ])("fits the header bound in %s", (_kind, unit) => {
    const longest = unit.repeat(SETTINGS_PASSPHRASE_MAX_LENGTH / unit.length);

    const encoded = encodeSettingsPassphrase(longest);

    expect(longest).toHaveLength(SETTINGS_PASSPHRASE_MAX_LENGTH);
    expect(encoded.length).toBeLessThanOrEqual(
      SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH,
    );
    expect(decodeSettingsPassphrase(encoded)).toBe(longest);
  });
});
