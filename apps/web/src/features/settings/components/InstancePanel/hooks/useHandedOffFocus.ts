import { useEffect, useRef, type RefObject } from "react";

/** Focus the returned element once it has committed, if the block it replaced handed focus off. */
export function useHandedOffFocus<
  Target extends HTMLElement = HTMLHeadingElement,
>(handedOff: boolean, onTaken: () => void): RefObject<Target | null> {
  const headingRef = useRef<Target>(null);

  useEffect(() => {
    const heading = headingRef.current;
    if (!handedOff || heading === null) {
      return;
    }
    heading.focus();
    onTaken();
  }, [handedOff, onTaken]);

  return headingRef;
}
