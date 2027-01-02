import { useEffect, type RefObject } from "react";

/**
 * Publishes an element's height as the root custom property `name`, so the
 * sticky parts below it stack under it: 0px while `active` is off and once
 * the element unmounts.
 */
export function usePublishedHeight(
  ref: RefObject<HTMLElement | null>,
  name: `--${string}`,
  active = true,
): void {
  useEffect(() => {
    const element = ref.current;
    const setHeight = (value: string) =>
      document.documentElement.style.setProperty(name, value);
    if (!active || element === null) {
      setHeight("0px");
      return;
    }
    let lastHeight = "";
    const publish = () => {
      const next = `${element.getBoundingClientRect().height}px`;
      if (next !== lastHeight) {
        lastHeight = next;
        setHeight(next);
      }
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      setHeight("0px");
    };
  }, [active, name, ref]);
}
