import { describe, expect, it } from "vitest";
import { FILE_BLOB_CACHE_MAX_BYTES, FILE_BLOB_MAX_BYTES } from "../consts";
import { splitFileLines } from "./file-range";
import { measureHeldBytes, measureHeldLineBytes } from "./held-bytes";

describe("measureHeldBytes", () => {
  it("sizes a Latin-1 string at one byte per unit, any other at two", () => {
    expect(measureHeldBytes("é".repeat(5))).toBe(5);
    expect(measureHeldBytes("ab€")).toBe(6);
  });
});

describe("measureHeldLineBytes", () => {
  it("charges each line its overhead and two bytes per character", () => {
    expect(measureHeldLineBytes(["ab", ""])).toBe(84);
  });

  it("fits the largest file one read may fetch in the cache", () => {
    const emptyLines = splitFileLines("\n".repeat(FILE_BLOB_MAX_BYTES));

    expect(measureHeldLineBytes(emptyLines)).toBeLessThan(
      FILE_BLOB_CACHE_MAX_BYTES,
    );
  });
});
