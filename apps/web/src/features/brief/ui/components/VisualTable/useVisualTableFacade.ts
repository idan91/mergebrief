import { useEffect, useRef, useState } from "react";

/** Whether the table is wider than its card, which makes the card a scroller to focus. */
export function useVisualTableFacade() {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return undefined;
    }
    const observer = new ResizeObserver(() =>
      setScrollable(scroller.scrollWidth > scroller.clientWidth),
    );
    observer.observe(scroller);

    return () => observer.disconnect();
  }, []);

  return { scrollerRef, scrollable };
}
