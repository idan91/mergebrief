/**
 * Folder barrel for the gh-CLI PR-fetch surface. Folder-internal plumbing
 * (repoSlug) deliberately stays off it.
 */
export {
  fetchCommitDate,
  fetchCompareCommitCount,
  fetchCompareDiff,
  fetchPrDiff,
  fetchPrMetadata,
  isCommitish,
  metadataFromView,
  parseGhOpenPullRequests,
  resolveFullSha,
} from "./fetch";
export {
  fetchReviewComments,
  fetchReviewCommentsCreatedBy,
  isCommentOutdated,
  normalizeReviewComment,
} from "./comments";
export { ghPrSource, type PrSource } from "./source";
export { buildGhPrSpanSource } from "./span-source";
