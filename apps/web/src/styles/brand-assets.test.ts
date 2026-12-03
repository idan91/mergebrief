import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const STYLES_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_PUBLIC_DIR = join(STYLES_DIR, "../../public");
const DOCS_SITE_PUBLIC_DIR = join(STYLES_DIR, "../../../docs-site/public");
const MEDIA_DIR = join(STYLES_DIR, "../../../../docs/media");
const APP_LOGO_PX = 512;
const IHDR_WIDTH_OFFSET = 16;
const IHDR_HEIGHT_OFFSET = 20;
const VIEW_BOX = /viewBox="0 0 (\d+) (\d+)"/;

const SHARED_ICONS = ["favicon.svg", "favicon-16.png", "apple-touch-icon.png"];

describe("brand assets", () => {
  it("exports the App logo PNG at 512px from its 512 SVG canvas", async () => {
    const png = await readFile(join(MEDIA_DIR, "github-app-logo.png"));
    const svg = await readFile(join(MEDIA_DIR, "github-app-logo.svg"), "utf8");
    const [, svgWidth, svgHeight] = VIEW_BOX.exec(svg) ?? [];

    expect([svgWidth, svgHeight].map(Number)).toEqual([
      APP_LOGO_PX,
      APP_LOGO_PX,
    ]);
    expect([
      png.readUInt32BE(IHDR_WIDTH_OFFSET),
      png.readUInt32BE(IHDR_HEIGHT_OFFSET),
    ]).toEqual([APP_LOGO_PX, APP_LOGO_PX]);
  });

  it.each(SHARED_ICONS)(
    "ships a byte-identical %s on the docs site",
    async (icon) => {
      const web = await readFile(join(WEB_PUBLIC_DIR, icon));
      const docsSite = await readFile(join(DOCS_SITE_PUBLIC_DIR, icon));

      expect(docsSite.equals(web)).toBe(true);
    },
  );
});
