import {
  HISTORY_KEY,
  CHANGE_RETURN_ATTRIBUTE,
  restoreReviewControl,
} from "@web/utils/review-return";
import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { ReviewFlowStore } from "@web/features/review/session";
import type { LineSelection } from "@web/features/review/utils";
import type { ChunkWindowRegistry } from "../reading/chunk-windows";
import type { BriefAddressPort } from "./types";

interface ReturnPoint {
  key: string;
  control: WeakRef<HTMLElement>;
  change: string | undefined;
  top: number;
  selection: LineSelection | null;
}

const MAX_RETURN_POINTS = 20;
const MOUNT_FRAMES = 12;

// A virtualised change may have remounted. Its guest host key belongs
// to the same comparison, never just a matching path or line number.
function findControl(point: ReturnPoint) {
  const prior = point.control.deref();
  if (prior?.isConnected && prior.dataset["changeReturn"] === point.change) {
    return prior;
  }
  if (!point.change) {
    return undefined;
  }
  const controls = document.querySelectorAll<HTMLElement>(
    `[${CHANGE_RETURN_ATTRIBUTE}]`,
  );
  const matches = Array.from(controls).filter(
    (control) => control.dataset["changeReturn"] === point.change,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function restoreControl(point: ReturnPoint, flow: ReviewFlowStore) {
  const control = findControl(point);
  if (!control?.isConnected || control.getClientRects().length === 0) {
    return false;
  }
  const { actions } = flow.getState();
  if (point.selection) {
    actions.selectLines(point.selection);
  } else {
    actions.clearLineSelection();
  }
  restoreReviewControl(control, point.top);
  return true;
}

export function useReviewReturn(
  briefId: string,
  flow: ReviewFlowStore,
  navigate: BriefAddressPort["navigateLink"],
  windows: RefObject<ChunkWindowRegistry>,
) {
  const router = useRouter({ warn: false });
  const returns = useRef<ReturnPoint[]>([]);
  const pending = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!router) {
      return;
    }
    const points = returns.current;
    let frame = 0;
    // The router restores pixels on commit. Restore the invoking control
    // after that write, with the destination scope mounted and measured.
    const unsubscribe = router.subscribe("onRendered", ({ toLocation }) => {
      cancelAnimationFrame(frame);
      const key = toLocation.state[HISTORY_KEY];
      const point = points.findLast((entry) => entry.key === key);
      if (point) {
        let remaining = MOUNT_FRAMES;
        let mount = point.change;
        const land = () => {
          if (router.history.location.state[HISTORY_KEY] !== key) {
            return;
          }
          if (restoreControl(point, flow)) {
            return;
          }
          if (mount && windows.current.scrollToChunk(mount)) {
            mount = undefined;
            frame = requestAnimationFrame(land);
            return;
          }
          remaining -= 1;
          if (remaining > 0) {
            frame = requestAnimationFrame(land);
          }
        };
        frame = requestAnimationFrame(land);
      }
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      points.length = 0;
      pending.current = undefined;
    };
  }, [briefId, flow, router, windows]);

  const detour = useCallback(
    (jump: () => boolean, link?: string) => {
      const key = router?.history.location.state[HISTORY_KEY];
      const control = document.activeElement;
      if (
        !key ||
        !(control instanceof HTMLElement) ||
        control === document.body
      ) {
        return jump();
      }
      const point = {
        key,
        change: control.dataset["changeReturn"],
        control: new WeakRef(control),
        top: control.getBoundingClientRect().top,
        selection: flow.getState().lineSelection,
      };
      if (!jump()) {
        return false;
      }
      pending.current = link;
      const points = returns.current;
      points.push(point);
      if (points.length > MAX_RETURN_POINTS) {
        points.shift();
      }
      return true;
    },
    [flow, router],
  );

  const navigateLink = useCallback(
    (link: string | undefined) => {
      const push = link !== undefined && pending.current === link;
      pending.current = undefined;
      if (push) {
        navigate(link, { replace: false });
      } else {
        navigate(link);
      }
    },
    [navigate],
  );

  return { detour, navigateLink };
}
