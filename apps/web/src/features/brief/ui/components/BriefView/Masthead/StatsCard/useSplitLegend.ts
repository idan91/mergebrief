import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import type { ConcernShare } from "../types";
import { hasConcernSplit } from "../utils";
import { fitsSplitList } from "./utils";

interface SplitLegend {
  cardRef: RefObject<HTMLDivElement | null>;
  legendRef: RefObject<HTMLUListElement | null>;
  vertical: boolean;
}

export function useSplitLegend(shares: readonly ConcernShare[]): SplitLegend {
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

    const measure = () => {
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
    };

    // A state update from the first observer delivery can miss the first paint.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(split);
    observer.observe(legend);
    return () => observer.disconnect();
  }, [itemCount]);

  return { cardRef, legendRef, vertical };
}
