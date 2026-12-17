import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import type { GroupView } from "../../../../model/utils/view-model";
import { deriveGroupHeadingId, deriveGroupSectionId } from "../utils";
import { readPinnedGroup } from "./utils";

export function usePinnedGroup(
  frame: RefObject<HTMLDivElement | null>,
  groups: readonly GroupView[],
  phone: boolean,
): GroupView | undefined {
  const [index, setIndex] = useState<number>();
  const pinnedId = useRef<string | undefined>(undefined);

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

    const update = () => {
      const row = element.getBoundingClientRect();
      const { index: next, focusTarget } = readPinnedGroup(anchors, row);
      const nextId = next === undefined ? undefined : groups[next]?.id;
      const transfer =
        pinnedId.current !== nextId && element.contains(document.activeElement);
      if (transfer) {
        focusTarget?.focus({ preventScroll: true });
      }
      pinnedId.current = nextId;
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

  const group = index === undefined ? undefined : groups[index];
  return group;
}
