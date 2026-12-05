// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SearchInput, type SearchInputProps } from ".";

function makeSearchInput(overrides: Partial<SearchInputProps> = {}) {
  return (
    <SearchInput
      clearLabel="Clear the search"
      focusKey={overrides.focusKey}
      inputRef={createRef<HTMLInputElement>()}
      label="Search pull requests"
      placeholder="Search"
      value={overrides.value ?? ""}
      onChange={overrides.onChange ?? vi.fn()}
      onClear={overrides.onClear ?? vi.fn()}
      onKeyDown={vi.fn()}
    />
  );
}

afterEach(cleanup);

describe("SearchInput", () => {
  it("hints its focus key while empty, out of the reading order", () => {
    render(makeSearchInput({ focusKey: "/" }));

    const hint = screen.getByText("/");
    expect(hint.closest("[aria-hidden='true']")).not.toBeNull();
    expect(
      screen.getByRole("searchbox").getAttribute("aria-keyshortcuts"),
    ).toBe("/");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("trades the hint for a clear button once it holds text", () => {
    const onClear = vi.fn();
    render(makeSearchInput({ focusKey: "/", value: "auth", onClear }));

    expect(screen.queryByText("/")).toBeNull();
    screen.getByRole("button", { name: "Clear the search" }).click();
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("draws no hint and names no key when no key focuses it", () => {
    render(makeSearchInput());

    const input = screen.getByRole("searchbox", {
      name: "Search pull requests",
    });
    expect(input.hasAttribute("aria-keyshortcuts")).toBe(false);
    expect(input.parentElement?.querySelector("kbd")).toBeNull();
  });
});
