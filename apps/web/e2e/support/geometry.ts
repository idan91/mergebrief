import type { Locator } from "@playwright/test";

/** Layout rounds a sub-pixel edge either way. */
export const EDGE_TOLERANCE_PX = 1;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The element's box in the viewport; throws when it draws none. */
export async function readBox(target: Locator): Promise<Box> {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error("the element has no box");
  }
  return box;
}

export function getBottom(box: Box): number {
  return box.y + box.height;
}

export function getRight(box: Box): number {
  return box.x + box.width;
}

export function getMiddle(box: Box): number {
  return box.y + box.height / 2;
}

/** Scrolls the page at once, so that the element's edge sits `viewportY` below the viewport's top. */
export async function scrollEdgeTo(
  target: Locator,
  edge: "top" | "bottom",
  viewportY = 0,
): Promise<void> {
  await target.evaluate(
    (element, { side, y }) => {
      const top = element.getBoundingClientRect()[side] - y;
      window.scrollBy({ top, behavior: "instant" });
    },
    { side: edge, y: viewportY },
  );
}
