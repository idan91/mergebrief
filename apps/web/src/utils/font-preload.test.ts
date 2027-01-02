import { describe, expect, it } from "vitest";

import { buildFontPreload } from "./font-preload";

describe("buildFontPreload", () => {
  it("asks for the file the way the stylesheet's own font request does", () => {
    const link = buildFontPreload("/assets/sans.woff2");

    expect(link).toEqual({
      rel: "preload",
      as: "font",
      type: "font/woff2",
      href: "/assets/sans.woff2",
      crossOrigin: "anonymous",
    });
  });
});
