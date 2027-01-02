// @vitest-environment jsdom
// The jsdom pragma makes the plugin resolve the client branch here.
import { describe, expect, it } from "vitest";

import { getSsrWarnSink } from "./ssrWarnSink";

describe("getSsrWarnSink in the browser", () => {
  it("resolves undefined in the browser, leaving parsers silent", async () => {
    expect(typeof window).toBe("object");
    await expect(getSsrWarnSink()).resolves.toBeUndefined();
  });
});
