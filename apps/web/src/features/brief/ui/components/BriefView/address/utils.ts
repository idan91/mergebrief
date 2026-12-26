import {
  buildBriefSearchParams,
  resolveBriefSearch,
  type BriefSearchParams,
} from "../../../../model/comparison/compare-state";
import type { BriefComparisonPlan } from "../../../../model/comparison/types";
import type { BriefAddress, ScopeExitOptions } from "../types";
import type { BriefAddressPort } from "./types";

export interface BriefAddressInput {
  port: BriefAddressPort;
  searchParams: BriefSearchParams;
  /** Each route normalises the Scope exit its own way. */
  exitChangesScope: (options?: ScopeExitOptions) => void;
  revisionPending: boolean;
}

export interface FileAddressInput {
  comparisonPlan: BriefComparisonPlan;
  port: BriefAddressPort;
  searchParams: BriefSearchParams;
  revisionPending: boolean;
}

/** The screen never writes the View/Compare trio itself, so the port's `navigateSearch` stays with the route. */
export function buildBriefAddress({
  port,
  searchParams,
  exitChangesScope,
  revisionPending,
}: BriefAddressInput): BriefAddress {
  return {
    searchParams,
    link: port.link,
    navigateLink: port.navigateLink,
    setFocusParam: port.setFocusParam,
    clearDiffParam: port.clearDiffParam,
    exitChangesScope,
    revisionPending,
  };
}

/** A direct Changes link may have selected the default comparison implicitly. */
export function buildFileAddress(input: FileAddressInput): BriefAddress {
  const { port, searchParams, comparisonPlan } = input;
  function exitChangesScope(options?: ScopeExitOptions): void {
    const resolved = resolveBriefSearch(searchParams, {
      previousBrief: comparisonPlan.previousBrief !== undefined,
      lastReview: comparisonPlan.lastReview !== undefined,
    });
    const next = buildBriefSearchParams(
      "full",
      resolved.compare,
      searchParams.diff,
    );
    port.navigateSearch(next, options);
  }

  return buildBriefAddress({ ...input, exitChangesScope });
}
