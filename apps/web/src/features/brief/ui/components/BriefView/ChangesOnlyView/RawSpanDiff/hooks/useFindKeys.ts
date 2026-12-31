import { useEffect, useEffectEvent } from "react";

import {
  type KeyPress,
  readShortcutKey,
} from "@web/utils/single-key-shortcuts";

/** Find and find next, with Ctrl or Cmd held. */
const FIND_KEYS: ReadonlySet<string> = new Set(["f", "g"]);
/** The same keys by position, for a layout that types another letter there. */
const FIND_CODE_PATTERN = /^Key[FG]$/;
const FIND_NAMED_KEY = "F3";

type FindKeyPress = Pick<KeyPress, "key" | "metaKey" | "ctrlKey"> & {
  readonly code: string;
};

function isFindKey(press: FindKeyPress): boolean {
  const letter =
    FIND_KEYS.has(readShortcutKey(press)) || FIND_CODE_PATTERN.test(press.code);
  const chord = letter && (press.metaKey || press.ctrlKey);

  return chord || press.key === FIND_NAMED_KEY;
}

/**
 * Runs when the reader presses a key that opens the browser's find. The page
 * gets the press first and leaves it to the browser.
 */
export function useFindKeys(onFind: () => void): void {
  const handleFind = useEffectEvent(onFind);
  useEffect(() => {
    function readPress(event: KeyboardEvent): void {
      if (isFindKey(event)) {
        handleFind();
      }
    }
    window.addEventListener("keydown", readPress, { capture: true });
    return () =>
      window.removeEventListener("keydown", readPress, { capture: true });
  }, []);
}
