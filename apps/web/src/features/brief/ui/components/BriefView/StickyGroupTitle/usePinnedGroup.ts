import { useLayoutEffect, useState, type RefObject } from "react";

import type { GroupView } from "../../../../model/utils/view-model";
import { deriveGroupHeadingId, deriveGroupSectionId } from "../utils";
import { findPinnedGroupIndex } from "./utils";

export function usePinnedGroup(
  frame: RefObject<HTMLDivElement | null>,
  groups: readonly GroupView[],
  phone: boolean,
): GroupView | undefined {
  const [index, setIndex] = useState(-1);

  useLayoutEffect(() => {
    const element = frame.current;
    const inactive = !phone || !element;
    if (inactive) {
      return;
    }
    const anchors = groups.map((group) => {
      const headingId = deriveGroupHeadingId(group.id);
      const sectionId = deriveGroupSectionId(group.id);
      return {
        heading: document.getElementById(headingId) ?? undefined,
        section: document.getElementById(sectionId) ?? undefined,
        lastChunkId: group.chunks.at(-1)?.id,
      };
    });
    let previous = -1;
    const update = () => {
      const row = element.getBoundingClientRect();
      const next = findPinnedGroupIndex(anchors, row);
      const transfer =
        previous !== next && element.contains(document.activeElement);
      if (transfer) {
        const heading = anchors[next]?.heading ?? anchors[previous]?.heading;
        heading?.focus({ preventScroll: true });
      }
      previous = next;
      setIndex(next);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(document.body);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [frame, groups, phone]);

  return groups[index];
}
