import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useViewerId } from "@web/features/account";
import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import { useReviewActions, useReviewFlow } from "../../session";
import { buildReviewPlansQueryOptions } from "../../session/plans/queries";
import type { SessionWriteTarget } from "../../session/writes";

export function useMyReviewFacade(
  target: SessionWriteTarget,
  revisionPending: boolean,
) {
  const viewerId = useViewerId();
  const heading = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLTextAreaElement>(null);
  const { setPlanPanel } = useReviewActions();
  const panel = useReviewFlow((state) => state.planPanel);
  const open = !revisionPending && panel !== null && viewerId !== undefined;
  // Once opened, the dialog stays mounted so a question being written survives a close.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) {
    setMounted(true);
  }
  useEffect(() => {
    if (panel !== null && !open) {
      setPlanPanel(null);
    }
  }, [panel, open, setPlanPanel]);

  const scope = { ...target, viewerId: viewerId ?? "" };
  const query = useQuery({
    ...buildReviewPlansQueryOptions(scope),
    enabled: viewerId !== undefined && !revisionPending,
  });
  const hasPlans = query.data !== undefined && query.data.plans.length > 0;
  const asked = open && panel.groupId !== undefined ? panel : undefined;

  function openList(opener: HTMLElement) {
    setPlanPanel({ opener });
  }

  function close() {
    // Clearing the last plan removes the header button this dialog came from.
    if (panel?.opener.isConnected === false) {
      document.getElementById(MAIN_CONTENT_ID)?.focus({ preventScroll: true });
    }
    setPlanPanel(null);
  }

  return {
    viewerId,
    scope,
    query,
    open,
    mounted,
    hasPlans,
    asked,
    opener: panel?.opener,
    heading,
    question,
    initialFocus: asked ? question : heading,
    openList,
    close,
  };
}
