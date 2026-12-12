import { useEffect, useRef, useState } from "react";

/**
 * A field's text, and the text it settles on once the reader pauses for
 * `delayMs`. An emptied field settles at once: there is nothing left to wait
 * for. The settled text is trimmed.
 */
export function useDebouncedText(delayMs: number) {
  const [text, setText] = useState("");
  const [settledText, setSettledText] = useState("");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function change(next: string): void {
    setText(next);
    window.clearTimeout(timer.current);

    const trimmed = next.trim();
    if (trimmed === "") {
      setSettledText("");
      return;
    }
    timer.current = window.setTimeout(() => setSettledText(trimmed), delayMs);
  }

  return {
    text,
    settledText,
    /** The reader typed past the settled text and the pause has not passed. */
    settling: text.trim() !== settledText,
    change,
  };
}
