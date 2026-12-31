import {
  HISTORY_INDEX,
  HISTORY_KEY,
  CHANGE_RETURN_ATTRIBUTE,
  REVISION_EVIDENCE_SELECTOR,
  REVISION_HEADING_SELECTOR,
  restoreReviewControl,
} from "@web/utils/review-return";
import { useRouter } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import type { ReviewFlowStore } from "@web/features/review/session";
import type { LineSelection } from "@web/features/review/utils";
import type { ChunkWindowRegistry } from "../reading/chunk-windows";
import type { BriefAddressPort, ExplanationReturn } from "./types";

interface ReturnPoint {
  key: string;
  /** Where its history entry sits, for a return past later entries. */
  index: number;
  control: WeakRef<HTMLElement>;
  change: string | undefined;
  evidence: string | undefined;
  top: number;
  selection: LineSelection | null;
}

interface OpenReturn extends ExplanationReturn {
  point: ReturnPoint;
}

const MAX_RETURN_POINTS = 20;
const MOUNT_FRAMES = 12;

// A virtualised change may have remounted. Its guest host key belongs
// to the same comparison, never just a matching path or line number.
function findControl(point: ReturnPoint) {
  if (point.evidence) {
    const containers = document.querySelectorAll<HTMLElement>(
      REVISION_EVIDENCE_SELECTOR,
    );
    const matches = Array.from(containers).filter(
      (node) =>
        !node.closest("[hidden]") &&
        node.dataset["revisionEvidence"] === point.evidence,
    );
    const [container] = matches;
    if (!container || matches.length !== 1) {
      return undefined;
    }
    const disclosure = container.closest("details");
    if (disclosure && !disclosure.open) {
      disclosure.open = true;
    }
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-expanded="false"]',
    );
    if (button) {
      button.click();
      return undefined;
    }
    return Array.from(
      container.querySelectorAll<HTMLElement>(`[${CHANGE_RETURN_ATTRIBUTE}]`),
    ).find((control) => control.dataset["changeReturn"] === point.change);
  }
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

function focusRevisionHeading() {
  const headings = document.querySelectorAll<HTMLElement>(
    REVISION_HEADING_SELECTOR,
  );
  const heading = Array.from(headings).find(
    (node) => node.getClientRects().length > 0,
  );
  heading?.focus();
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

export interface ReviewReturn {
  readonly detour: (
    jump: () => boolean,
    link?: string,
    title?: string,
  ) => boolean;
  readonly navigateLink: (link: string | undefined) => void;
  readonly explanationReturn: OpenReturn | undefined;
  readonly returnToExplanation: () => void;
}

export function useReviewReturn(
  briefId: string,
  flow: ReviewFlowStore,
  navigate: BriefAddressPort["navigateLink"],
  windows: RefObject<ChunkWindowRegistry>,
  leaveFocus: () => void,
): ReviewReturn {
  const router = useRouter({ warn: false });
  const returns = useRef<ReturnPoint[]>([]);
  const pending = useRef<string | undefined>(undefined);
  const [openReturn, setOpenReturn] = useState<OpenReturn>();

  const frame = useRef(0);
  const scheduleRestore = useCallback(
    (point: ReturnPoint, key: string) => {
      if (!router) {
        return;
      }
      cancelAnimationFrame(frame.current);
      let remaining = MOUNT_FRAMES;
      let mount = point.evidence ? undefined : point.change;
      const land = () => {
        if (router.history.location.state[HISTORY_KEY] !== key) {
          return;
        }
        if (restoreControl(point, flow)) {
          return;
        }
        if (mount && windows.current.scrollToChunk(mount)) {
          mount = undefined;
          frame.current = requestAnimationFrame(land);
          return;
        }
        remaining -= 1;
        if (remaining > 0) {
          frame.current = requestAnimationFrame(land);
        } else if (point.evidence) {
          focusRevisionHeading();
        }
      };
      frame.current = requestAnimationFrame(land);
    },
    [router, flow, windows],
  );

  useEffect(() => {
    if (!router) {
      return;
    }
    const points = returns.current;
    // The router restores pixels on commit. Restore the invoking control
    // after that write, with the destination scope mounted and measured.
    const unsubscribe = router.subscribe("onRendered", ({ toLocation }) => {
      cancelAnimationFrame(frame.current);
      const { [HISTORY_KEY]: key, [HISTORY_INDEX]: index } = toLocation.state;
      setOpenReturn((open) => {
        const returned =
          open && (open.point.key === key || index < open.point.index);
        return returned ? undefined : open;
      });
      const point = points.findLast((entry) => entry.key === key);
      if (point) {
        scheduleRestore(point, point.key);
      }
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame.current);
      points.length = 0;
      pending.current = undefined;
      setOpenReturn(undefined);
    };
  }, [briefId, router, scheduleRestore]);

  const detour = useCallback(
    (jump: () => boolean, link?: string, title?: string) => {
      const entry = router?.history.location.state;
      const key = entry?.[HISTORY_KEY];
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
        index: entry[HISTORY_INDEX],
        change: control.dataset["changeReturn"],
        evidence: control.closest<HTMLElement>(REVISION_EVIDENCE_SELECTOR)
          ?.dataset["revisionEvidence"],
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
      if (title !== undefined) {
        setOpenReturn({ title, opener: control, point });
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

  const returnToExplanation = () => {
    if (!router || !openReturn) {
      return;
    }
    const { point } = openReturn;
    const entry = router.history.location.state;
    const steps = point.index - entry[HISTORY_INDEX];
    // Written before the move: Focus rewrites the entry it is left on, and a
    // rewritten entry no longer matches its return point.
    flushSync(() => {
      leaveFocus();
      setOpenReturn(undefined);
    });
    router.history.flush();
    if (steps < 0) {
      router.history.go(steps);
      return;
    }
    // Opening the passage the URL already named added no entry to leave.
    if (!restoreControl(point, flow) && point.evidence) {
      scheduleRestore(
        point,
        router.history.location.state[HISTORY_KEY] ?? point.key,
      );
    }
  };

  return {
    detour,
    navigateLink,
    explanationReturn: openReturn,
    returnToExplanation,
  };
}
