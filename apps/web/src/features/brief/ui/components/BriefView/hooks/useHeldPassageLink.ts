import { useEffect, useRef } from "react";
import { DiffSides } from "types/comments";
import type { ExplanationPassage } from "types/explanation";

/**
 * Only the loaded diff names a renamed file's old path. A link to such lines
 * pressed earlier is followed again once the diff lands, while the reader is
 * still on it. Returns whether the link now waits.
 */
export function useHeldPassageLink(diffSettled: boolean) {
  const held = useRef<HTMLElement>(undefined);

  useEffect(() => {
    const link = held.current;
    held.current = undefined;
    if (diffSettled && link && link === document.activeElement) {
      link.click();
    }
  }, [diffSettled]);

  return ({ side }: ExplanationPassage): boolean => {
    const link = document.activeElement;
    const waits = !diffSettled && side === DiffSides.OLD;
    if (!waits || !(link instanceof HTMLElement)) {
      return false;
    }
    held.current = link;
    return true;
  };
}
