import { describe, expect, it } from "vitest";

import { ReceiptSections } from "./types";
import { pickFirstSection } from "./utils";

describe("pickFirstSection", () => {
  it("opens on the risks while any are open", () => {
    expect(pickFirstSection(2, true)).toBe(ReceiptSections.RISKS);
  });

  it("opens on the generation origin once nothing is open", () => {
    expect(pickFirstSection(0, true)).toBe(ReceiptSections.ORIGIN);
  });

  it("opens on the risks when there is no generation origin", () => {
    expect(pickFirstSection(0, false)).toBe(ReceiptSections.RISKS);
  });
});
