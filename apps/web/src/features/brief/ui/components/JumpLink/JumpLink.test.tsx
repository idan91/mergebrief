// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { JumpLink } from ".";

describe("JumpLink", () => {
  it("wears the mark for a move within the page", () => {
    render(<JumpLink>Go to it</JumpLink>);

    const link = screen.getByRole("button", { name: "Go to it" });
    expect(
      link.querySelector('[data-icon="arrow-elbow-down-right"]'),
    ).not.toBeNull();
    expect(link.querySelector('[data-icon="arrow-up-right"]')).toBeNull();
  });
});
