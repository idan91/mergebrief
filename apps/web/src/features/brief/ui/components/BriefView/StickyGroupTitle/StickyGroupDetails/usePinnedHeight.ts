import { useLayoutEffect, type RefObject } from "react";

export function usePinnedHeight(panel: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) {
      return;
    }

    const root = document.documentElement.style;
    const publish = () => {
      const height = element.getBoundingClientRect().height;
      const next = `${String(height)}px`;
      if (root.getPropertyValue("--pinned-group-h") !== next) {
        root.setProperty("--pinned-group-h", next);
      }
    };

    publish();
    const size = new ResizeObserver(publish);
    size.observe(element);
    return () => {
      size.disconnect();
      root.removeProperty("--pinned-group-h");
    };
  }, [panel]);
}
