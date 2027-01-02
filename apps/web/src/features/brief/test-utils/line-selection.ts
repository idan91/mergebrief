import { fireEvent, waitFor } from "@testing-library/react";
import { DiffSides } from "types";

import { LINE_ATTRIBUTES } from "@web/components/DiffRows/consts";
import { SELECT_ANCHOR_SELECTOR } from "../ui/components/BriefView/DiffTable/consts";

/** New line 10's pressable number cell. */
const LINE_TEN_NUMBER_SELECTOR = `td${SELECT_ANCHOR_SELECTOR}[${LINE_ATTRIBUTES[DiffSides.NEW]}="10"]`;

/** Presses and releases on new line 10's number, as a pick of that one line. */
export async function selectLineTen(): Promise<void> {
  const cell = await waitFor(() => {
    const found = document.querySelector(LINE_TEN_NUMBER_SELECTOR);
    if (!(found instanceof HTMLElement)) {
      throw new Error("expected a number cell");
    }
    return found;
  });
  const row = cell.closest("tr");
  if (row === null) {
    throw new Error("expected a row");
  }
  fireEvent.mouseDown(cell);
  fireEvent.mouseUp(row);
}
