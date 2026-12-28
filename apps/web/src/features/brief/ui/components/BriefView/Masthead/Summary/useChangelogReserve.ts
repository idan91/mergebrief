import { useRef, useLayoutEffect, type RefObject } from "react";
import { CHANGELOG_HEIGHT_PROPERTY } from "../consts";

export interface ChangelogReserve {
  readonly detailsRef: RefObject<HTMLDivElement | null>;
  readonly changelogRef: RefObject<HTMLDivElement | null>;
}

export function useChangelogReserve(
  expanded: boolean,
  summary: string,
): ChangelogReserve {
  const detailsRef = useRef<HTMLDivElement>(null);
  const changelogRef = useRef<HTMLDivElement>(null);
  // Reserve only the live disclosure height. The rest of the grid remains
  // free to resize when switching views, wrapping text or opening the rail.
  useLayoutEffect(() => {
    const details = detailsRef.current;
    const changelog = changelogRef.current;
    if (!details || !changelog) {
      return;
    }
    const measure = () => {
      details.style.setProperty(
        CHANGELOG_HEIGHT_PROPERTY,
        `${changelog.getBoundingClientRect().height}px`,
      );
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(changelog);
    return () => {
      observer.disconnect();
      details.style.removeProperty(CHANGELOG_HEIGHT_PROPERTY);
    };
  }, [expanded, summary]);

  return { detailsRef, changelogRef };
}
