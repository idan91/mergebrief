// Curated utils entry: the route-state vocabulary the routes resolve against,
// and the PR-state reading the Inbox shares.
export {
  selectBriefRouteState,
  type BriefRouteState,
  type Span,
} from "./briefRouteState";
export { isBriefPath } from "./brief-path";
export { prefetchSupportingReads } from "./brief-prefetch";
export { resolveDbTimeline, type RevisionRequest } from "./dbTimeline";
export {
  endHoverDiff,
  prefetchSpanDiff,
  readDiffPreloadPath,
  setWantedPull,
} from "./diff-prefetch";
export { isNoLongerOpen } from "./pr-state";
