import { AccessLevels, HttpMethods, type HttpMethod } from "types";
import {
  OperationKinds,
  ProductActionIds,
  ProductQueryIds,
  type ProductOperationId,
  type ProductOperationTable,
} from "./types";

/** `Path` keeps each path a literal, which the endpoint union is built from. */
function defineQuery<Path extends string>(path: Path) {
  return {
    kind: OperationKinds.QUERY,
    classification: AccessLevels.READ,
    method: HttpMethods.GET,
    path,
  } as const;
}

// The one place an operation's full path is written; the api asserts every
// composed route against its row.
export const ProductOperations = {
  [ProductQueryIds.LIST_INBOX]: defineQuery("/api/inbox"),
  [ProductQueryIds.LIST_REPOS]: defineQuery("/api/repos"),
  [ProductQueryIds.LIST_TOKENS]: defineQuery("/api/auth/tokens"),
  [ProductQueryIds.LIST_COLLABORATORS]: defineQuery(
    "/api/repos/:repoId/collaborators",
  ),
  [ProductQueryIds.SEARCH_MENTION_SUGGESTIONS]: defineQuery(
    "/api/repos/:repoId/mention-suggestions",
  ),
  [ProductQueryIds.RESOLVE_MENTION_TARGETS]: defineQuery(
    "/api/repos/:repoId/mention-targets",
  ),
  [ProductQueryIds.READ_CONVERSATION]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/conversation",
  ),
  [ProductQueryIds.READ_EXPLANATION]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/explanation",
  ),
  [ProductQueryIds.READ_EXPLANATION_HISTORY]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/explanation/history",
  ),
  [ProductQueryIds.READ_EXPLANATION_EVIDENCE]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/explanation/:resultId/evidence",
  ),
  [ProductQueryIds.ESTIMATE_EXPLANATION]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/explanation/estimate",
  ),
  [ProductQueryIds.READ_EXPLANATION_REQUEST]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/explanation/requests/:id",
  ),
  [ProductQueryIds.READ_SHARED_SPAN]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/shared-span",
  ),
  [ProductQueryIds.READ_PULL]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber",
  ),
  [ProductQueryIds.READ_GENERATION_CLAIMS]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/generation",
  ),
  [ProductQueryIds.READ_SPEND]: defineQuery("/api/spend"),
  [ProductQueryIds.READ_EXPLANATION_POLICY]: defineQuery(
    "/api/instance-settings/explanation-policy",
  ),
  [ProductQueryIds.READ_INSTANCE_CONFIG]: defineQuery("/api/instance-config"),
  [ProductQueryIds.READ_ALLOWED_LISTS]: defineQuery(
    "/api/instance-settings/allowed",
  ),
  [ProductQueryIds.FIND_ALLOWED_PERSON]: defineQuery(
    "/api/instance-settings/allowed/users/lookup",
  ),
  [ProductQueryIds.LIST_ALLOWED_ACCOUNT_CANDIDATES]: defineQuery(
    "/api/instance-settings/allowed/accounts/candidates",
  ),
  [ProductQueryIds.READ_CONNECTIONS]: defineQuery(
    "/api/instance-settings/connections",
  ),
  [ProductQueryIds.READ_TRACKERS]: defineQuery(
    "/api/instance-settings/trackers",
  ),
  [ProductQueryIds.LIST_PROVIDER_MODELS]: defineQuery(
    "/api/instance-settings/models/:provider",
  ),
  [ProductQueryIds.READ_TRIGGER_CONDITIONS]: defineQuery(
    "/api/instance-settings/trigger-conditions",
  ),
  [ProductQueryIds.LIST_TRIGGER_CONDITION_PULLS]: defineQuery(
    "/api/instance-settings/trigger-conditions/pulls",
  ),
  [ProductQueryIds.TRY_TRIGGER_CONDITIONS]: defineQuery(
    "/api/instance-settings/trigger-conditions/try",
  ),
  [ProductQueryIds.READ_BRIEF]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/brief",
  ),
  [ProductQueryIds.READ_BRIEF_CONTEXT]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/brief-context",
  ),
  [ProductQueryIds.READ_BRIEF_LAYOUT]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/brief-layout",
  ),
  [ProductQueryIds.READ_PLANNED_GROUPS]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/planned-groups",
  ),
  [ProductQueryIds.READ_MARKS]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/marks",
  ),
  [ProductQueryIds.READ_DELTA]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/delta",
  ),
  [ProductQueryIds.READ_NARRATIVE]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/narrative",
  ),
  [ProductQueryIds.READ_DIFF]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/diff",
  ),
  [ProductQueryIds.READ_SAVED_ITEMS]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/session/saved-items",
  ),
  [ProductQueryIds.READ_REVIEW_SESSION]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/session",
  ),
  [ProductQueryIds.READ_CAPABILITIES]: defineQuery("/api/capabilities"),
  [ProductQueryIds.READ_FILE_RANGE]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/file-range",
  ),
  [ProductQueryIds.READ_STACK]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/stack",
  ),
  [ProductQueryIds.READ_ATTACHMENT]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/attachments/:assetId",
  ),
  [ProductQueryIds.READ_COMMITTED_FILE]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/committed-file",
  ),
  [ProductQueryIds.LIST_VIDEO_ASSETS]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/video-assets",
  ),
  [ProductQueryIds.LIST_LOCAL_BRIEFS]: defineQuery("/api/local-briefs"),
  [ProductQueryIds.READ_LOCAL_BRIEF]: defineQuery("/api/local-briefs/:briefId"),
  [ProductQueryIds.READ_LOCAL_BRIEF_DIFFS]: defineQuery(
    "/api/local-briefs/:briefId/diffs",
  ),
  [ProductQueryIds.READ_LOCAL_COMPARISON_MARKS]: defineQuery(
    "/api/local-briefs/:briefId/comparison-marks",
  ),
  [ProductQueryIds.READ_LOCAL_REVISION_NARRATIVE]: defineQuery(
    "/api/local-briefs/:briefId/revision-narrative",
  ),
  [ProductQueryIds.READ_REVIEW_ATTEMPT]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/review/attempts/:id",
  ),
  [ProductQueryIds.READ_SHARED_REVIEWS]: defineQuery(
    "/api/repos/:repoId/pulls/:prNumber/reviews/shared",
  ),
  [ProductActionIds.REQUEST_EXPLANATION]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/explanation/requests",
  },
  [ProductActionIds.PREVIEW_REVIEW]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/review/preview",
  },
  [ProductActionIds.CONFIRM_REVIEW]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/review/confirm",
  },
  [ProductActionIds.SUBMIT_REVIEW]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/review",
  },
  [ProductActionIds.MARK_READY]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/ready",
  },
  [ProductActionIds.REGENERATE_BRIEF]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/regenerate",
  },
  [ProductActionIds.CREATE_INLINE_COMMENT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/comments",
  },
  [ProductActionIds.REPLY_TO_COMMENT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/comments/:commentId/replies",
  },
  [ProductActionIds.RESOLVE_THREAD]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/comments/:commentId/resolve",
  },
  [ProductActionIds.UNRESOLVE_THREAD]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/comments/:commentId/unresolve",
  },
  [ProductActionIds.GENERATE_BRIEF]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/generate",
  },
  [ProductActionIds.DELETE_PULL]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/repos/:repoId/pulls/:prNumber",
  },
  [ProductActionIds.DELETE_OWN_PULL]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/inbox/:repoId/:prNumber",
  },
  [ProductActionIds.ARCHIVE_PULL]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/archive",
  },
  [ProductActionIds.UNARCHIVE_PULL]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/unarchive",
  },
  [ProductActionIds.TURN_ON_GENERATE_EVERY_PUSH]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/generate-every-push/on",
  },
  [ProductActionIds.TURN_OFF_GENERATE_EVERY_PUSH]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/generate-every-push/off",
  },
  [ProductActionIds.MINT_TOKEN]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/auth/tokens",
  },
  [ProductActionIds.REVOKE_TOKEN]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/auth/tokens/:id",
  },
  [ProductActionIds.REVOKE_SESSIONS]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/auth/sessions",
  },
  [ProductActionIds.UPLOAD_ATTACHMENT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/attachments",
  },
  [ProductActionIds.PURGE_ATTACHMENTS]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.EXTERNAL_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/repos/:repoId/attachments",
  },
  [ProductActionIds.CREATE_DRAFT_COMMENT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/session/comments",
  },
  [ProductActionIds.UPDATE_DRAFT_COMMENT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PATCH,
    path: "/api/repos/:repoId/pulls/:prNumber/session/comments/:draftId",
  },
  [ProductActionIds.REANCHOR_DRAFT_COMMENT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/repos/:repoId/pulls/:prNumber/session/comments/:draftId/anchor",
  },
  [ProductActionIds.DELETE_DRAFT_COMMENT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/repos/:repoId/pulls/:prNumber/session/comments/:draftId",
  },
  [ProductActionIds.MARK_CHUNK_READ]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/session/chunks/:chunkId/read",
  },
  [ProductActionIds.MARK_CHUNK_UNREAD]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/session/chunks/:chunkId/unread",
  },
  [ProductActionIds.RECLASSIFY_GROUP]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/repos/:repoId/pulls/:prNumber/session/groups/:groupId/classification",
  },
  [ProductActionIds.DISMISS_RISK]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/session/risks/dismiss",
  },
  [ProductActionIds.ADDRESS_RISK]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/session/risks/address",
  },
  [ProductActionIds.REOPEN_RISK]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/repos/:repoId/pulls/:prNumber/session/risks/reopen",
  },
  [ProductActionIds.SET_SAVED_ITEM]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/repos/:repoId/pulls/:prNumber/session/saved-items/:id",
  },
  [ProductActionIds.CLEAR_SAVED_ITEM]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/repos/:repoId/pulls/:prNumber/session/saved-items/:id",
  },
  [ProductActionIds.SET_REVIEW_OUTCOME]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/repos/:repoId/pulls/:prNumber/session/outcome",
  },
  [ProductActionIds.DISMISS_VERSION_NOTICE]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/version/dismiss",
  },
  [ProductActionIds.ADD_ALLOWED_PERSON]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/instance-settings/allowed/users",
  },
  [ProductActionIds.REMOVE_ALLOWED_PERSON]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/instance-settings/allowed/users/:entryId",
  },
  [ProductActionIds.ADD_ALLOWED_ACCOUNT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/instance-settings/allowed/accounts",
  },
  [ProductActionIds.REMOVE_ALLOWED_ACCOUNT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/instance-settings/allowed/accounts/:entryId",
  },
  [ProductActionIds.SET_EXPLANATION_POLICY]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/explanation-policy",
  },
  [ProductActionIds.SET_DAILY_CAP]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/daily-cap",
  },
  [ProductActionIds.SET_DRAFT_DEBOUNCE]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/draft-debounce",
  },
  [ProductActionIds.SET_GENERATOR]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/generator",
  },
  [ProductActionIds.SET_FULL_REGENERATION]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/full-regeneration",
  },
  [ProductActionIds.SET_DETAIL_CONCURRENCY]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/detail-concurrency",
  },
  [ProductActionIds.SET_HUGE_SPAN_RATIO]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/huge-span-ratio",
  },
  [ProductActionIds.SET_REVISION_NARRATIVE]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/revision-narrative",
  },
  [ProductActionIds.SET_FORCE_MULTI_CALL]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/force-multi-call",
  },
  [ProductActionIds.SET_HARD_TIMEOUT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/hard-timeout",
  },
  [ProductActionIds.SET_INACTIVITY_TIMEOUT]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/inactivity-timeout",
  },
  [ProductActionIds.SET_KILL_GRACE]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/kill-grace",
  },
  [ProductActionIds.SAVE_CONNECTION]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/connections/:type",
  },
  [ProductActionIds.REMOVE_CONNECTION]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/instance-settings/connections/:type",
  },
  [ProductActionIds.REFRESH_PROVIDER_MODELS]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/instance-settings/models/:provider/refresh",
  },
  [ProductActionIds.SET_TRIGGER_CONDITIONS]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/trigger-conditions",
  },
  [ProductActionIds.SET_LINK_FETCH]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/link-fetch",
  },
  [ProductActionIds.SET_JIRA_LINK_HOSTS]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/connections/jira/link-hosts",
  },
  [ProductActionIds.ADD_TRACKER]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.POST,
    path: "/api/instance-settings/trackers",
  },
  [ProductActionIds.CHANGE_TRACKER]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/trackers/:entryId",
  },
  [ProductActionIds.REMOVE_TRACKER]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.DELETE,
    path: "/api/instance-settings/trackers/:entryId",
  },
  [ProductActionIds.SET_ATTACHMENT_LIMITS]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/attachments",
  },
  [ProductActionIds.SET_PULL_REQUEST_RETENTION]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/pull-request-retention",
  },
  [ProductActionIds.SET_AUDIT_RETENTION]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/audit-retention",
  },
  [ProductActionIds.SET_UPDATE_CHECK]: {
    kind: OperationKinds.ACTION,
    classification: AccessLevels.PRIVATE_WRITE,
    method: HttpMethods.PUT,
    path: "/api/instance-settings/update-check",
  },
} as const satisfies ProductOperationTable;

type ProductOperationRows = typeof ProductOperations;

export type ProductEndpoint = {
  readonly [Id in ProductOperationId]: `${ProductOperationRows[Id]["method"]} ${ProductOperationRows[Id]["path"]}`;
}[ProductOperationId];

export type RouteEndpoint = `${HttpMethod} ${string}`;

/** One rule for a row and a composed route, so the two compare. */
export function formatEndpoint(
  method: HttpMethod,
  path: string,
): RouteEndpoint {
  const endpoint: RouteEndpoint = `${method} ${path}`;
  return endpoint;
}

const PRODUCT_ENDPOINTS: ReadonlySet<RouteEndpoint> = new Set(
  Object.values(ProductOperations).map((row) =>
    formatEndpoint(row.method, row.path),
  ),
);

function isProductEndpoint(value: RouteEndpoint): value is ProductEndpoint {
  return PRODUCT_ENDPOINTS.has(value);
}

export function formatProductEndpoint(id: ProductOperationId): ProductEndpoint {
  const row = ProductOperations[id];
  const endpoint = formatEndpoint(row.method, row.path);
  // Narrows the string the table itself built, so it cannot fail.
  if (!isProductEndpoint(endpoint)) {
    throw new Error(`operation "${id}" formats outside the operation table`);
  }
  return endpoint;
}
