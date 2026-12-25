// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { ShortenedFiles } from ".";

it("counts the one generated file it did not read", () => {
  render(<ShortenedFiles paths={["meta/snapshot.json"]} />);

  expect(screen.getByText("1 generated file was not read")).toBeTruthy();
});

it("folds every path behind the count", () => {
  const paths = Array.from({ length: 7 }, (_, index) => `gen/${index}.json`);
  render(<ShortenedFiles paths={paths} />);

  const fold = screen
    .getByText("7 generated files were not read")
    .closest("details");
  expect(fold?.open).toBe(false);
  const listed = screen.getAllByRole("listitem", { hidden: true });
  expect(listed.map((item) => item.textContent)).toEqual(paths);
});
