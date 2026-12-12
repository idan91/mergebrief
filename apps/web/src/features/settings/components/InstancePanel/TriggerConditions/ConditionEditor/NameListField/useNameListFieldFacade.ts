import { useState, type KeyboardEvent } from "react";

import type { ListNotice } from "../../../allowed-lists/types";
import { addName, removeName } from "./utils";

function isAddKey(key: string): boolean {
  return key === "Enter" || key === ",";
}

/**
 * A list of typed names: Enter or a comma adds what is typed, Backspace in
 * an empty field takes the last name off, and a name the list cannot take
 * stays in the field under the reason.
 */
export function useNameListFieldFacade(
  names: readonly string[],
  onChange: (names: readonly string[]) => void,
) {
  const [text, setText] = useState("");
  const [refusal, setRefusal] = useState<ListNotice>();

  function type(next: string): void {
    setText(next);
    setRefusal(undefined);
  }

  function add(): void {
    const added = addName(names, text);
    if (!added.ok) {
      setRefusal(added.refusal);
      return;
    }
    setText("");
    if (added.names !== names) {
      onChange(added.names);
    }
  }

  function remove(name: string): void {
    onChange(removeName(names, name));
  }

  function press(event: KeyboardEvent<HTMLInputElement>): void {
    if (isAddKey(event.key)) {
      event.preventDefault();
      add();
      return;
    }
    const last = names.at(-1);
    if (event.key === "Backspace" && text === "" && last !== undefined) {
      remove(last);
    }
  }

  return { text, refusal, type, add, remove, press };
}
