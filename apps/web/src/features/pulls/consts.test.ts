import { describe, expect, it } from "vitest";

import { createI18n } from "i18n";

import { GenerateNotices } from "./consts";
import { readRegenerateNotice } from "./hooks/regenerate-brief/utils";
import { RegenerateResultKinds } from "./types";

const { t } = createI18n();

describe("GenerateNotices", () => {
  it("stays quiet on a queued run", () => {
    expect(
      readRegenerateNotice(t, RegenerateResultKinds.QUEUED, GenerateNotices),
    ).toBe(undefined);
  });
});
