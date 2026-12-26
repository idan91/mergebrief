// Curated utils entry: the route-state vocabulary the routes resolve against,
// and the PR-state reading the Inbox shares.
export {
  deriveBriefRouteState,
  resolveMetaPollMs,
  selectBriefRouteState,
  shouldPollMeta,
  type BriefRouteState,
  type Span,
} from "./briefRouteState";
export { isBriefPath } from "./brief-path";
export { prefetchSupportingReads } from "./brief-prefetch";
export {
  buildRevisionTimelineViewFromDb,
  formatRevisionKey,
  resolveDbTimeline,
  type DbTimelinePoint,
  type RevisionRequest,
} from "./dbTimeline";
export {
  endHoverDiff,
  prefetchSpanDiff,
  readDiffPreloadPath,
  setWantedPull,
  type SpanDiffPrefetch,
} from "./diff-prefetch";
export { isNoLongerOpen } from "./pr-state";
