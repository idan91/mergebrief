// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MatchedText } from ".";

function readMarked(text: string, match: string): string | undefined {
  const { container } = render(<MatchedText match={match} text={text} />);
  expect(container.textContent).toBe(text);
  return container.querySelector("mark")?.textContent;
}

describe("MatchedText", () => {
  it("marks the match in its own letter case", () => {
    expect(readMarked("src/Foo.ts", "foo")).toBe("Foo");
  });

  it("marks the match after a letter that lowercases longer", () => {
    expect(readMarked("İx-foo.ts", "foo")).toBe("foo");
  });

  it("marks a match that holds a letter that lowercases longer", () => {
    expect(readMarked("src/İx.ts", "İx".toLowerCase())).toBe("İx");
  });

  it("marks nothing for an empty match", () => {
    expect(readMarked("src/foo.ts", "")).toBeUndefined();
  });
});
