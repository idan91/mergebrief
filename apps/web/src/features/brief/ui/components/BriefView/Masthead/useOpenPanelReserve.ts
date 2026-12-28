import { useRef, useLayoutEffect, type RefObject } from "react";
import {
  BAR_PANEL_SELECTOR,
  OPEN_BAR_SELECTOR,
} from "@web/components/CollapsibleBar/consts";
import { PANEL_HEIGHT_PROPERTY } from "./consts";

export interface OpenPanelReserve {
  readonly gridRef: RefObject<HTMLDivElement | null>;
  readonly stackRef: RefObject<HTMLDivElement | null>;
}

export function useOpenPanelReserve(): OpenPanelReserve {
  const stackRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // Reserve the open panels' height below the card. The grid can then align
  // the closed rows at any width, including when a view drops Conversation.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    const stack = stackRef.current;
    if (!grid || !stack) {
      return;
    }

    const observer = new ResizeObserver(() => {
      const panels = stack.querySelectorAll(
        `:scope > * > ${OPEN_BAR_SELECTOR} > ${BAR_PANEL_SELECTOR}`,
      );
      let height = 0;
      for (const panel of panels) {
        height += panel.getBoundingClientRect().height;
      }
      grid.style.setProperty(PANEL_HEIGHT_PROPERTY, `${height}px`);
    });
    observer.observe(stack);
    return () => observer.disconnect();
  }, []);

  return { gridRef, stackRef };
}
