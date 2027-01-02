import { PrStates, type PrState } from "types";
import type { UnknownValue } from "@web/utils/open-enum/types";

import type { PrSummary } from "../types";

/** The PR-meta fields the superseded stop reads. */
export type SupersededStopSource = Pick<PrSummary, "state" | "appInstalled">;

/** A closed or merged PR; a state this bundle does not know stays neutral. */
export function isNoLongerOpen(prState: PrState | UnknownValue): boolean {
  return prState === PrStates.CLOSED || prState === PrStates.MERGED;
}

/**
 * Whether a superseded row has nothing coming after it. An installation run
 * on a closed PR stands down as superseded. A url row never stops: it
 * supersedes only when its head moved, and the worker queues that head.
 */
export function isSupersededForGood(meta: SupersededStopSource): boolean {
  return meta.appInstalled && isNoLongerOpen(meta.state);
}
