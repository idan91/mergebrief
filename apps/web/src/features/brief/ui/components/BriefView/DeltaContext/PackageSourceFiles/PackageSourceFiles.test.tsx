// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PackageSourceFiles } from ".";

afterEach(cleanup);

describe("PackageSourceFiles", () => {
  it("lists a path with a bidi override by a visible escape", () => {
    render(<PackageSourceFiles files={["\u202Ec.npmrc", "שלום/.npmrc"]} />);

    const items = screen.getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "[U+202E]c.npmrc",
      "שלום/.npmrc",
    ]);
  });
});
