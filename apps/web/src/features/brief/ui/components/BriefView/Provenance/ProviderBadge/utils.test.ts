import { describe, expect, it } from "vitest";
import { deriveModelLabel } from "./utils";

describe("deriveModelLabel", () => {
  it.each([
    ["small", "", "small"],
    ["123456789", "", "123456789"],
    ["x123456789", "x", "123456789"],
    ["model-20261217", "model", "-20261217"],
    ["model🟦12345678", "model", "🟦12345678"],
  ])("keeps the end of %s intact", (model, prefix, suffix) => {
    const label = deriveModelLabel(model);
    expect(label.prefix).toBe(prefix);
    expect(label.suffix).toBe(suffix);
    expect(label.effort).toBe("");
  });
  it("reserves the version and the effort together", () => {
    const label = deriveModelLabel("model-20261217", "medium");
    expect(label.effort).toBe(" · medium");
    expect(label.prefixStyle.maxInlineSize).toBe("calc(100% - 18ch)");
  });
});
