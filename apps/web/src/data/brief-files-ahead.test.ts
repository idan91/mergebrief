import { describe, expect, it } from "vitest";

import { listBriefFilesAhead } from "./brief-files-ahead";

describe("listBriefFilesAhead", () => {
  it("adds the syntax worker after the route's own files", () => {
    const files = listBriefFilesAhead(["/assets/a.css", "/assets/brief.js"]);

    expect(files).toEqual([
      "/assets/a.css",
      "/assets/brief.js",
      expect.stringContaining("diffTokens/worker"),
    ]);
  });

  it("adds nothing when the server listed no file to download ahead", () => {
    expect(listBriefFilesAhead([])).toEqual([]);
  });
});
