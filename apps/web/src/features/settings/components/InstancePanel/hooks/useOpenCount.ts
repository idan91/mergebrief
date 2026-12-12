import { useState } from "react";

/**
 * How many times a dialog has opened. Keying its content on it makes each
 * opening start empty: the shared `Modal` keeps the last content through its
 * exit, so a dialog that reopens before the exit ends would otherwise keep
 * what was typed in it.
 */
export function useOpenCount(open: boolean): number {
  const [count, setCount] = useState(open ? 1 : 0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setCount(count + 1);
    }
  }
  return count;
}
