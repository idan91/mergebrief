// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { expect, it, vi } from "vitest";
import { Button } from "@web/components/Button";
import { RepositoryPicker, type RepositoryPickerProps } from "./index";

const first = { repoId: "123", fullName: "acme/api" };
const second = { repoId: "456", fullName: "other/api" };

type PickerState = Partial<
  Pick<RepositoryPickerProps, "loading" | "failed" | "full" | "repos">
>;

function renderPicker(
  {
    loading = false,
    failed = false,
    full = false,
    repos = [first, second],
  }: PickerState = {},
  initialText = "",
) {
  const retry = vi.fn();
  const select = vi.fn();
  const submit = vi.fn();

  function Form() {
    const input = useRef<HTMLInputElement>(null);
    const [text, setText] = useState(initialText);
    return (
      <form onSubmit={submit}>
        <fieldset>
          <RepositoryPicker
            repos={repos}
            text={text}
            onType={setText}
            onSelect={(repo) => {
              select(repo);
              setText("");
            }}
            inputRef={input}
            loading={loading}
            failed={failed}
            full={full}
            onRetry={retry}
          />
        </fieldset>
        <Button type="submit">Save</Button>
      </form>
    );
  }

  render(<Form />);
  const field = screen.getByRole<HTMLInputElement>("combobox", {
    name: "Search repositories",
  });
  field.focus();
  return { field, select, submit, retry };
}

it("selects a matching full name once on click and keeps input focus", () => {
  const { field, select, submit } = renderPicker();
  fireEvent.change(field, { target: { value: "OTHER/Ap" } });
  const result = screen.getByRole("option", { name: second.fullName });
  expect(screen.getAllByRole("option")).toHaveLength(1);
  expect(fireEvent.mouseDown(result)).toBe(false);
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(result);
  expect(select).toHaveBeenCalledExactlyOnceWith(second);
  expect(submit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("");
  expect(field.getAttribute("aria-expanded")).toBe("false");
});

it("draws no tick on the row the arrows are on", () => {
  const { field } = renderPicker();
  fireEvent.change(field, { target: { value: "api" } });
  fireEvent.keyDown(field, { key: "ArrowDown" });

  const active = screen.getByRole("option", { selected: true });
  expect(active.querySelector("svg")).toBeNull();
});

it("moves through partial matches and adds only the active one on Enter", () => {
  const { field, select } = renderPicker();
  fireEvent.change(field, { target: { value: "pi" } });
  const list = screen.getByRole("listbox");
  expect(field.getAttribute("aria-controls")).toBe(list.id);
  fireEvent.keyDown(field, { key: "ArrowDown" });
  const start = screen.getByRole("option", {
    name: first.fullName,
    selected: true,
  });
  expect(field.getAttribute("aria-activedescendant")).toBe(start.id);
  fireEvent.keyDown(field, { key: "ArrowUp" });
  const end = screen.getByRole("option", {
    name: second.fullName,
    selected: true,
  });
  expect(field.getAttribute("aria-activedescendant")).toBe(end.id);
  expect(document.activeElement).toBe(field);
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
  expect(select).toHaveBeenCalledExactlyOnceWith(second);
  expect(field.hasAttribute("aria-activedescendant")).toBe(false);
});

it("dismisses without committing or submitting on Escape, Tab or blur", () => {
  const { field, select } = renderPicker();
  fireEvent.change(field, { target: { value: "api" } });
  fireEvent.keyDown(field, { key: "ArrowDown" });
  fireEvent.keyDown(field, { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(field.value).toBe("api");
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
  fireEvent.click(field);
  expect(screen.getByRole("listbox")).toBeDefined();
  expect(fireEvent.keyDown(field, { key: "Tab" })).toBe(true);
  expect(screen.queryByRole("listbox")).toBeNull();
  fireEvent.keyDown(field, { key: "ArrowUp" });
  expect(screen.getByRole("listbox")).toBeDefined();
  fireEvent.blur(field);
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(select).not.toHaveBeenCalled();
});

it("leaves navigation and confirmation to the IME during composition", () => {
  const { field, select } = renderPicker();
  fireEvent.keyDown(field, { key: "ArrowDown" });
  const active = field.getAttribute("aria-activedescendant");
  for (const key of ["ArrowDown", "Escape", "Enter"]) {
    expect(fireEvent.keyDown(field, { key, isComposing: true })).toBe(true);
    expect(field.getAttribute("aria-activedescendant")).toBe(active);
  }
  fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
  expect(select).not.toHaveBeenCalled();
});

it("announces no matches and lets Enter confirm a single match", () => {
  const { field, select } = renderPicker();
  fireEvent.change(field, { target: { value: "123" } });
  expect(screen.getByRole("status").textContent).toBe(
    "No matching repositories.",
  );
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
  expect(select).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: " ACME/api " } });
  expect(screen.getByRole("status").textContent).toBe("1 matching repository.");
  fireEvent.keyDown(field, { key: "Enter" });
  expect(select).toHaveBeenCalledExactlyOnceWith(first);
});

it.each([
  { state: { loading: true }, message: "Loading repositories…" },
  {
    state: { full: true },
    message: "Remove a repository before adding another.",
  },
  { state: { repos: [] }, message: "No repositories available to add." },
])(
  "explains why selection is unavailable with $message",
  ({ state, message }) => {
    const { field, select } = renderPicker(state);
    expect(screen.getByRole("status").textContent).toBe(message);
    fireEvent.click(field);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(screen.queryByRole("option")).toBeNull();
    expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
    expect(select).not.toHaveBeenCalled();
  },
);

it("explains failure and returns focus to search on retry", () => {
  const { field, submit, retry } = renderPicker({ failed: true });
  const message = screen.getByRole("status");
  expect(field.getAttribute("aria-describedby")).toBe(message.id);
  expect(message.textContent).toBe("Couldn’t load repositories.");
  fireEvent.click(field);
  expect(screen.queryByRole("listbox")).toBeNull();
  const button = screen.getByRole("button", { name: "Retry" });
  button.focus();
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledOnce();
  expect(submit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field);
});

it("respects a fieldset disabled while the list is open", () => {
  const { field, select } = renderPicker();
  fireEvent.keyDown(field, { key: "ArrowDown" });
  const result = screen.getByRole("option", { name: first.fullName });
  const group = screen.getByRole<HTMLFieldSetElement>("group");
  group.disabled = true;
  expect(field.matches(":disabled")).toBe(true);
  expect(result.matches(":disabled")).toBe(true);
  result.click();
  fireEvent.keyDown(field, { key: "Enter" });
  expect(select).not.toHaveBeenCalled();
});

it("lets Enter pick the exact full name ahead of similar matches", () => {
  const longer = { repoId: "777", fullName: "acme/api-client" };
  const { field, select } = renderPicker({ repos: [first, longer] });
  fireEvent.change(field, { target: { value: "acme/api" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(select).toHaveBeenCalledExactlyOnceWith(first);
});

it("keeps the input focused through a tap and only selects on click", () => {
  const { field, select } = renderPicker();
  fireEvent.click(field);
  const option = screen.getByRole("option", { name: second.fullName });
  expect(fireEvent.pointerDown(option, { pointerType: "touch" })).toBe(false);
  fireEvent.pointerUp(option, { pointerType: "touch" });
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(option);
  expect(select).toHaveBeenCalledExactlyOnceWith(second);
  expect(document.activeElement).toBe(field);
});

it("can clear an unfinished search after a failed refresh", () => {
  const { field, select, submit } = renderPicker({ failed: true }, "api");
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(field.value).toBe("");
  expect(document.activeElement).toBe(field);
  expect(select).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});
