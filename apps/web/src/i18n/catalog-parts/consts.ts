import type { FileRoutesById } from "../../routeTree.gen";
import {
  CatalogPartNames,
  type CatalogPartName,
  type PageCatalogPart,
} from "./types";

/** The root route's id in the built route manifest. */
export const ROOT_ROUTE_ID = "__root__";

/**
 * What each page's part takes out of the root part. A key no entry covers
 * ships with the root, so a new section is correct before it is small.
 */
export const PAGE_CATALOG_PARTS: readonly PageCatalogPart[] = [
  {
    name: CatalogPartNames.SETTINGS,
    subtrees: ["instance", "spend", "tokens"],
  },
  {
    name: CatalogPartNames.BRIEF,
    subtrees: ["brief", "review", "conversation", "explanation"],
  },
];

/**
 * Subtrees inside a page's part that a file of another page also reads, so
 * they stay in the root part. The build's catalog check names a missing one.
 */
export const SHARED_SUBTREES: readonly string[] = [
  "brief.compareTitles",
  "brief.details.applied",
  "brief.details.notApplied",
  "brief.shortcuts",
  "conversation.digestGeneral",
  "conversation.digestOutdated",
  "instance.connections.detail.purpose",
  "instance.connections.notice",
  "instance.connections.purpose",
  "review.comment.addReviewComment",
  "review.comment.anchorCross",
  "review.comment.pathTooLongToPost",
  "review.comment.startReview",
  "review.comment.tooLongToPost",
];

/** Sections only the worker and the docs site render. */
export const UNRENDERED_SUBTREES: readonly string[] = [
  "entryComment",
  "docsSite",
];

/** The parts a route's own files may read besides the root part. */
export const ROUTE_CATALOG_PARTS: Partial<
  Record<keyof FileRoutesById, readonly CatalogPartName[]>
> = {
  "/settings": [CatalogPartNames.SETTINGS],
  "/repos/$repoId/pulls/$prNumber": [CatalogPartNames.BRIEF],
  "/briefs/$briefId": [CatalogPartNames.BRIEF],
};
