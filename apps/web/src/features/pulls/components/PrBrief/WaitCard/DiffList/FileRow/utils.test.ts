import { describe, expect, it } from "vitest";

import { formatFolderLabel, isRowPinned } from "./utils";

describe("formatFolderLabel", () => {
  it("shows the folders below the shared one with a trailing slash", () => {
    expect(formatFolderLabel("apps/web/src/hooks", "apps/web")).toBe(
      "src/hooks/",
    );
  });

  it("shows nothing for a file directly in the shared folder", () => {
    expect(formatFolderLabel("apps/web", "apps/web")).toBe("");
  });

  it("shows the whole folder when the files share none", () => {
    expect(formatFolderLabel("docs", "")).toBe("docs/");
  });

  it("shows nothing for a file at the repo root", () => {
    expect(formatFolderLabel("", "")).toBe("");
  });
});

describe("isRowPinned", () => {
  it("reads a row drawn below the top of its file as pinned", () => {
    expect(isRowPinned({ fileTop: -640, rowTop: 52 })).toBe(true);
  });

  it("reads a row at the top of its file as not pinned", () => {
    expect(isRowPinned({ fileTop: 300, rowTop: 300 })).toBe(false);
  });

  it("allows the row a sub-pixel offset from its file", () => {
    expect(isRowPinned({ fileTop: 299.6, rowTop: 300 })).toBe(false);
  });
});
