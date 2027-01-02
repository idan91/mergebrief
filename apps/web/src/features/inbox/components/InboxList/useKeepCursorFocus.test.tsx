// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "@web/components/Button";

import { useKeepCursorFocus } from "./useKeepCursorFocus";

interface HarnessProps {
  initial: readonly string[];
  cursorKey: string;
  focusHeading: (options?: FocusOptions) => void;
  setCursorRow?: (index: number) => void;
}

function ignoreCursorMove(): void {}

const harness: { setRows?: (rows: readonly string[]) => void } = {};

/** Rows a test re-reads, with the cursor on `cursorKey`. */
function KeepCursorFocusHarness({
  initial,
  cursorKey,
  focusHeading,
  setCursorRow = ignoreCursorMove,
}: HarnessProps) {
  const [rows, setRows] = useState(initial);
  harness.setRows = setRows;
  const listsRef = useRef<HTMLDivElement>(null);
  const cursorRowRef = useRef<HTMLLIElement>(null);
  const cursorPresent = rows.includes(cursorKey);
  const cursorRow = cursorPresent ? cursorKey : rows[0];
  const { handleRowFocus, handleListsFocus, handleListsBlur } =
    useKeepCursorFocus({
      listsRef,
      cursorRowRef,
      cursorRowKey: cursorRow,
      rowsLayout: rows.join(" "),
      setCursorRow,
      focusHeading,
    });

  return (
    <div onBlur={handleListsBlur} onFocus={handleListsFocus} ref={listsRef}>
      <ol>
        {rows.map((row) => (
          <li key={row} ref={row === cursorRow ? cursorRowRef : undefined}>
            <div onFocus={() => handleRowFocus(row)}>
              <a data-row-link="" href={`#${row}`}>
                {row}
              </a>
              {createPortal(
                <Button variant="secondary">{`${row} menu`}</Button>,
                document.body,
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function rereadRows(rows: readonly string[]): void {
  act(() => harness.setRows?.(rows));
}

afterEach(cleanup);

describe("useKeepCursorFocus", () => {
  it("moves no cursor for focus in a row's portalled menu", () => {
    const setCursorRow = vi.fn();
    render(
      <KeepCursorFocusHarness
        cursorKey="a"
        focusHeading={() => {}}
        initial={["a", "b"]}
        setCursorRow={setCursorRow}
      />,
    );

    act(() => screen.getByRole("button", { name: "b menu" }).focus());

    expect(setCursorRow).not.toHaveBeenCalled();
  });

  it("ignores focus in another row's portalled menu", () => {
    const focusHeading = vi.fn();
    render(
      <KeepCursorFocusHarness
        cursorKey="a"
        focusHeading={focusHeading}
        initial={["a", "b"]}
      />,
    );
    act(() => screen.getByRole("button", { name: "b menu" }).focus());

    rereadRows(["c"]);

    expect(focusHeading).not.toHaveBeenCalled();
  });
});
