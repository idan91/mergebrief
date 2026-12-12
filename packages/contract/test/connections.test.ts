import { describe, expect, it } from "vitest";
import { ConnectionSecretBounds, parseConnectionSecret } from "../src/index";

const KEY = "sk-test-0123456789abcdef";

describe("parseConnectionSecret", () => {
  it("answers a key as it was sent", () => {
    expect(parseConnectionSecret(KEY)).toBe(KEY);
  });

  it("trims the space and the line break a paste leaves around a key", () => {
    expect(parseConnectionSecret(`  ${KEY}\n`)).toBe(KEY);
  });

  it("takes a key at each end of the length range", () => {
    const shortest = "k".repeat(ConnectionSecretBounds.MIN_LENGTH);
    const longest = "k".repeat(ConnectionSecretBounds.MAX_LENGTH);

    expect(parseConnectionSecret(shortest)).toBe(shortest);
    expect(parseConnectionSecret(longest)).toBe(longest);
  });

  it("refuses a key one character outside the length range", () => {
    const tooShort = "k".repeat(ConnectionSecretBounds.MIN_LENGTH - 1);
    const tooLong = "k".repeat(ConnectionSecretBounds.MAX_LENGTH + 1);

    expect(parseConnectionSecret(tooShort)).toBeUndefined();
    expect(parseConnectionSecret(tooLong)).toBeUndefined();
  });

  it("counts the length after trimming", () => {
    const padded = `${"k".repeat(ConnectionSecretBounds.MIN_LENGTH - 1)}  `;

    expect(parseConnectionSecret(padded)).toBeUndefined();
  });

  it.each([
    ["a space", "sk-test-01234567 89abcdef"],
    ["a tab", "sk-test-01234567\t89abcdef"],
    ["a line break", "sk-test-01234567\n89abcdef"],
    ["a NUL", "sk-test-01234567\u000089abcdef"],
    ["a delete character", "sk-test-01234567\u007f89abcdef"],
    ["a no-break space", "sk-test-01234567 89abcdef"],
  ])("refuses a key with %s inside it", (_name, secret) => {
    expect(parseConnectionSecret(secret)).toBeUndefined();
  });
});
