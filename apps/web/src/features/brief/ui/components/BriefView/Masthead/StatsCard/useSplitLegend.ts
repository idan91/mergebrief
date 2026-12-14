import { useLayoutEffect, useRef, useState } from "react";

import type { ConcernShare } from "../types";
import { hasConcernSplit } from "../utils";
import { fitsSplitList } from "./utils";

export function useSplitLegend(shares: readonly ConcernShare[]) {
  const itemCount = hasConcernSplit(shares) ? shares.length : 0;
  const cardRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLUListElement>(null);
  const [vertical, setVertical] = useState(false);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const legend = legendRef.current;
    const split = legend?.parentElement;
    if (!card || !legend || !split) {
      return;
    }

    const observer = new ResizeObserver(() => {
      const column = getComputedStyle(card).flexDirection === "column";
      if (!column || !split.clientHeight) {
        setVertical(false);
        return;
      }

      const style = getComputedStyle(split);
      const padding = Number.parseFloat(style.paddingBottom);
      const gap = Number.parseFloat(style.rowGap);
      const box = legend.getBoundingClientRect();
      const below = split.getBoundingClientRect().bottom - box.bottom - padding;
      const items = Array.from(
        legend.children,
        (item) => item.getBoundingClientRect().height,
      );
      const sectionCount = card.childElementCount;
      setVertical((current) =>
        fitsSplitList(box.height, below, sectionCount, items, gap, current),
      );
    });
    observer.observe(split);
    observer.observe(legend);
    return () => observer.disconnect();
  }, [itemCount]);

  return { cardRef, legendRef, vertical };
}
