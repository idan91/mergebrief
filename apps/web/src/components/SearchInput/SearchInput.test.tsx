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
      list={overrides.list}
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

  it("reads as a combobox over the list it filters, naming the active row", () => {
    render(makeSearchInput({ list: { id: "models", activeRowId: "row-2" } }));

    const input = screen.getByRole("combobox", {
      name: "Search pull requests",
    });
    expect(input.getAttribute("aria-controls")).toBe("models");
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-autocomplete")).toBe("list");
    expect(input.getAttribute("aria-activedescendant")).toBe("row-2");
  });

  it("names no active row while the list it filters has none", () => {
    render(makeSearchInput({ list: { id: "models", activeRowId: undefined } }));

    const input = screen.getByRole("combobox");
    expect(input.hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("stays a plain search box while it filters no list", () => {
    render(makeSearchInput());

    const input = screen.getByRole("searchbox");
    expect(input.hasAttribute("aria-controls")).toBe(false);
    expect(input.hasAttribute("aria-expanded")).toBe(false);
  });
});
