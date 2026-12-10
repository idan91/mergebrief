import {
  encodeSettingsPassphrase,
  SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH,
} from "contract";
import { describe, expect, it } from "vitest";

import { PASSPHRASE_MAX_LENGTH } from "./consts";

describe("PASSPHRASE_MAX_LENGTH", () => {
  it.each([
    ["three-byte units", "€"],
    ["surrogate pairs", "🔑"],
    ["one-byte units", "a"],
  ])("fits the header bound in %s", (_kind, unit) => {
    const longest = unit.repeat(PASSPHRASE_MAX_LENGTH / unit.length);

    expect(longest).toHaveLength(PASSPHRASE_MAX_LENGTH);
    expect(encodeSettingsPassphrase(longest).length).toBeLessThanOrEqual(
      SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH,
    );
  });
});
