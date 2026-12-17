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
    if (!phone || !element) {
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
      setIndex(findPinnedGroupIndex(anchors, row));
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

  const group = groups[index];
  const pinned = phone && group !== undefined;
  useLayoutEffect(() => {
    if (!pinned) {
      return;
    }
    const root = document.documentElement.style;
    root.setProperty("--pinned-group-h", "var(--group-title-h)");
    return () => {
      root.removeProperty("--pinned-group-h");
    };
  }, [pinned]);

  return group;
}
