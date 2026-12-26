// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { ShortenedFiles } from ".";

it("names the one generated file it did not read", () => {
  render(<ShortenedFiles paths={["meta/snapshot.json"]} />);

  expect(
    screen.getByText(
      "The explanation did not read the contents of 1 generated file:",
    ),
  ).toBeTruthy();
  expect(screen.getByText("meta/snapshot.json")).toBeTruthy();
  expect(screen.queryByRole("group")).toBeNull();
});

it("folds a long list after five and still holds every path", () => {
  const paths = Array.from({ length: 7 }, (_, index) => `gen/${index}.json`);
  render(<ShortenedFiles paths={paths} />);

  expect(
    screen.getByText(
      "The explanation did not read the contents of 7 generated files:",
    ),
  ).toBeTruthy();
  const fold = screen.getByText("2 more files").closest("details");
  expect(fold?.open).toBe(false);
  expect(fold?.contains(screen.getByText("gen/4.json"))).toBe(false);
  expect(fold?.contains(screen.getByText("gen/6.json"))).toBe(true);
});
