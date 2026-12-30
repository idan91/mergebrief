// The API composes its wire lines from `contract`'s map and the catalog renders
// the same lines from `errors.<code>`. The catalog may depend only on `types`,
// so it cannot import the vocabulary. The equality is pinned here because the
// CLI depends on both; a pin in `contract` would make every catalog edit
// select the API suite.
import { describe, expect, it } from "vitest";
import { en } from "i18n";
import { ApiErrorCodes, ApiErrorEnglishByCode } from "contract";

describe("wire error pin between api and catalog", () => {
  it("errors.* keys equal the ApiErrorCode vocabulary exactly", () => {
    expect(Object.keys(en.errors).toSorted()).toEqual(
      Object.values(ApiErrorCodes).toSorted(),
    );
  });

  it("every en template equals the api's composed English line", () => {
    for (const code of Object.values(ApiErrorCodes)) {
      expect(en.errors[code], `errors.${code}`).toBe(
        ApiErrorEnglishByCode[code],
      );
    }
  });
});
