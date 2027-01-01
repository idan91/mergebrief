import { describe, expect, it } from "vitest";

import { appI18n } from "../../../../../i18n/I18nProvider";
import { readEmptyCopyOverride, type EmptyCopySource } from "./utils";

describe("readEmptyCopyOverride", () => {
  const OPEN_META: EmptyCopySource = { appInstalled: true, state: "open" };

  it("keeps the default line on an open installation PR", () => {
    expect(readEmptyCopyOverride(appI18n.t, OPEN_META)).toBeUndefined();
  });

  it("promises no brief on a closed installation PR", () => {
    const closed = { ...OPEN_META, state: "closed" as const };

    expect(readEmptyCopyOverride(appI18n.t, closed)).toBe(
      appI18n.t("pulls.empty.notOpenCopy"),
    );
  });
});
