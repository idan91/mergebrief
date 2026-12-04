// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SearchInput, type SearchInputProps } from ".";

function makeSearchInput(overrides: Partial<SearchInputProps> = {}) {
  return (
    <SearchInput
      clearLabel="Clear the search"
      disabled={overrides.disabled ?? false}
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

  it("reads as unavailable and takes no text while disabled", () => {
    render(makeSearchInput({ disabled: true }));

    const input = screen.getByRole<HTMLInputElement>("searchbox");
    expect(input.getAttribute("aria-disabled")).toBe("true");
    expect(input.readOnly).toBe(true);
  });

  it("says nothing of availability and takes text while enabled", () => {
    render(makeSearchInput());

    const input = screen.getByRole<HTMLInputElement>("searchbox");
    expect(input.hasAttribute("aria-disabled")).toBe(false);
    expect(input.readOnly).toBe(false);
  });

  it("offers no clear button while disabled, whatever it holds", () => {
    render(makeSearchInput({ disabled: true, value: "auth" }));

    expect(screen.queryByRole("button")).toBeNull();
  });
});
