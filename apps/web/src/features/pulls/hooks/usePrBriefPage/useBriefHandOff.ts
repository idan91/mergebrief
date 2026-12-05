import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { prefetchBriefReads } from "../../utils/brief-prefetch";
import type { BriefRouteState } from "../../utils/briefRouteState";
import type { BriefHandOffInput } from "./types";
import { selectBriefHandOff } from "./utils";

/**
 * The state the page shows. A wait page whose brief has just finished stays
 * up while the Brief's first reads run, so the Brief replaces it in one
 * commit: a Brief mounted without them suspends, and the route's fallback is
 * an empty screen.
 */
export function useBriefHandOff(input: BriefHandOffInput): BriefRouteState {
  const { repoId, prNumber, state } = input;
  const queryClient = useQueryClient();
  const [handOff, setHandOff] = useState(() =>
    selectBriefHandOff(input, undefined),
  );
  const nextHandOff = selectBriefHandOff(input, handOff);
  if (nextHandOff !== handOff) {
    setHandOff(nextHandOff);
  }

  const reading = state.kind === "render" && nextHandOff !== undefined;
  const base = reading ? state.span.base : undefined;
  const head = reading ? state.span.head : undefined;
  useEffect(() => {
    if (base === undefined || head === undefined) {
      return undefined;
    }
    let current = true;
    const target = { repoId, prNumber, span: { base, head } };
    const endOnSettle = async () => {
      await prefetchBriefReads(queryClient, target);
      if (current) {
        setHandOff(undefined);
      }
    };
    void endOnSettle();
    return () => {
      current = false;
    };
  }, [base, head, prNumber, queryClient, repoId]);

  return reading ? nextHandOff.wait : state;
}
