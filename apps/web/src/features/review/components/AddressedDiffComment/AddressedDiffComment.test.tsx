// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { AddressedReviewComment } from "@web/features/brief/model";
import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";
import { AddressedDiffComment } from ".";

afterEach(cleanup);

const COMMENT: AddressedReviewComment = {
  id: "c1",
  file: "src/\u202Etxt.exe",
  line: 4,
  author: "octocat",
  body: "Looks off.",
  outdated: false,
};

describe("AddressedDiffComment", () => {
  it("names a diff comment's path with a bidi override by an escape", () => {
    render(<AddressedDiffComment comment={COMMENT} label="commented" />);

    expect(screen.getByText("src/[U+202E]txt.exe:4")).toBeTruthy();
  });

  it("marks the closed row as one that opens", () => {
    const folder = dirname(fileURLToPath(import.meta.url));
    const path = join(folder, "AddressedDiffComment.module.scss");
    const rules = parseCompiledRules(compileStylesheet(path));
    const marker = readDeclarations(rules, ".head::before");

    expect(marker.get("display")).toBe("list-item");
    expect(marker.get("list-style")).toBe("disclosure-closed inside");
  });
});
