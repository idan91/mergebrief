import type { OpenChangeReason } from "@floating-ui/react";
import { useRef, type PointerEvent } from "react";

import { PREVIEW_REST } from "@web/components/Callout/consts";
import { useCalloutRest } from "@web/components/Callout/useCalloutRest";
import type { DetailsSurface, DetailsSurfaceState } from "../types";
import { isReplaceableByPreview, pickLeaveTarget } from "../utils";
import { useSurfaceMove } from "./useSurfaceMove";

export function useDetailsSurface(
  surfaceId: string,
  chipEl: HTMLButtonElement | null,
  triggerEl: HTMLButtonElement | null,
): DetailsSurfaceState {
  const { openSurface, moveTo, pinOpen, isPinned, getLatestSurface } =
    useSurfaceMove(surfaceId, chipEl, triggerEl);
  const hoveredSurface = useRef<DetailsSurface | undefined>(undefined);
  const rest = useCalloutRest(PREVIEW_REST);

  // A surface that unmounts under a resting pointer sends its hover area no
  // leave, so an explicit move forgets the hover, and the rest it had
  // started, until the next enter.
  const forgetHover = () => {
    hoveredSurface.current = undefined;
    rest.disarm();
  };
  const close = () => {
    forgetHover();
    moveTo(undefined);
  };
  const closeFromCallout = (
    surface: DetailsSurface,
    reason?: OpenChangeReason,
  ) => {
    if (getLatestSurface() !== surface) {
      return;
    }
    if (reason === "escape-key") {
      close();
      return;
    }

    moveTo(pickLeaveTarget(surface, hoveredSurface.current, reason));
  };
  const pin = (surface: DetailsSurface) => {
    forgetHover();
    moveTo(surface);
    pinOpen();
  };
  const toggle = (surface: DetailsSurface) => {
    if (getLatestSurface() === surface) {
      close();
    } else {
      pin(surface);
    }
  };
  const previewOnHover = (surface: DetailsSurface, event: PointerEvent) => {
    if (event.pointerType !== "mouse") {
      return;
    }

    hoveredSurface.current = surface;
    const preview = () => {
      const replaceable = isReplaceableByPreview(
        getLatestSurface(),
        surface,
        isPinned(),
      );
      if (replaceable) {
        moveTo(surface);
      }
    };
    // The wait is for a pointer crossing closed triggers. With a surface
    // open, the enter is the hand-over its leave would make anyway.
    if (getLatestSurface() === undefined) {
      rest.arm(event, preview);
    } else {
      preview();
    }
  };
  const endHover = (surface: DetailsSurface) => {
    if (hoveredSurface.current === surface) {
      forgetHover();
    }
  };

  return {
    openSurface,
    close,
    closeFromCallout,
    pin,
    pinOpen,
    isPinned,
    toggle,
    previewOnHover,
    endHover,
  };
}
