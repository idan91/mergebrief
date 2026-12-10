import { useEffect, useEffectEvent, useRef, type RefObject } from "react";

/**
 * Calls `onSeen` when the element that follows the list's last row is on
 * screen, read from the laid-out page: a row's estimated height never counts
 * as seen. The watch starts again for every `listKey`, so each list is judged
 * on its own layout: one that still shows its end after a page lands is seen
 * again, and one that grew past it is not.
 */
export function useEndSeen(
  listKey: string,
  watching: boolean,
  onSeen: () => void,
): RefObject<HTMLDivElement | null> {
  const endRef = useRef<HTMLDivElement | null>(null);
  const reportSeen = useEffectEvent(onSeen);

  useEffect(() => {
    const end = endRef.current;
    if (!watching || end === null) {
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting === true) {
        reportSeen();
      }
    });
    observer.observe(end);

    return () => {
      observer.disconnect();
    };
  }, [listKey, watching]);

  return endRef;
}
