// The wire error contract, shared by the API that produces it and every
// client that reads it. Vocabulary only: the producing seam, its `no-store`
// posture and the `ApiError` classes stay in the API.
//
// A code needing two statuses is two codes, so `ApiErrorStatusByCode` is 1:1
// and `ApiErrorBody` is what a client can rely on being handed.
import { HttpStatuses, type HttpStatus, type ValueOf } from "types";

export const ApiErrorCodes = {
  UNAUTHORIZED: "unauthorized",
  SIGNED_OUT: "signed-out",
  INVALID_SIGNATURE: "invalid-signature",
  FORBIDDEN: "forbidden",
  GITHUB_PERMISSION: "github-permission",
  SCOPE_EXCEEDED: "scope-exceeded",
  HUMAN_ONLY: "human-only",
  NO_REPO_WRITE_ACCESS: "no-repo-write-access",
  REPO_ADMIN_ONLY: "repo-admin-only",
  OPERATOR_ONLY: "operator-only",
  SIGN_IN_TOO_OLD: "sign-in-too-old",
  ATTACHMENTS_DISABLED: "attachments-disabled",
  ATTACHMENTS_ADMIN_ONLY: "attachments-admin-only",
  NOT_FOUND: "not-found",
  INVALID_REQUEST: "invalid-request",
  ATTACHMENT_UNSUPPORTED_TYPE: "attachment-unsupported-type",
  NOT_A_PR_URL: "not-a-pr-url",
  SIGN_IN_FAILED: "sign-in-failed",
  ACCOUNT_NOT_ALLOWED: "account-not-allowed",
  REQUEST_TOO_LARGE: "request-too-large",
  DIFF_TOO_LARGE: "diff-too-large",
  DIFF_FETCH_TIMEOUT: "diff-fetch-timeout",
  FILE_NOT_FOUND: "file-not-found",
  FILE_TOO_LARGE: "file-too-large",
  FILE_NOT_TEXT: "file-not-text",
  MEDIA_TOO_LARGE: "media-too-large",
  MEDIA_STREAMS_BUSY: "media-streams-busy",
  THUMBNAILS_BUSY: "thumbnails-busy",
  DRAFT_ALREADY_PUBLISHED: "draft-already-published",
  DRAFT_ANCHOR_ORPHANED: "draft-anchor-orphaned",
  DRAFT_LIMIT_REACHED: "draft-limit-reached",
  SESSION_RECORD_LIMIT_REACHED: "session-record-limit-reached",
  SAVED_ITEM_CHANGED: "saved-item-changed",
  DRAFT_PUBLISH_PENDING: "draft-publish-pending",
  DRAFT_PUBLISH_IN_DOUBT: "draft-publish-in-doubt",
  ATTACHMENT_LIMIT_REACHED: "attachment-limit-reached",
  PENDING_REVIEW_HELD: "pending-review-held",
  REVIEW_NOT_DELIVERED: "review-not-delivered",
  REVIEW_PREVIEW_EXPIRED: "review-preview-expired",
  REVIEW_ALREADY_DELIVERED: "review-already-delivered",
  REVIEW_DELIVERY_UNCONFIRMED: "review-delivery-unconfirmed",
  EXPLANATION_ESTIMATE_EXPIRED: "explanation-estimate-expired",
  PR_CHANGED_SINCE_READ: "pr-changed-since-read",
  PR_REWRITTEN_SINCE_READ: "pr-rewritten-since-read",
  GENERATION_RUNNING: "generation-running",
  GENERATION_NOT_REGENERABLE: "generation-not-regenerable",
  SETTING_CHANGED_SINCE_READ: "setting-changed-since-read",
  SETTING_ENTRY_EXISTS: "setting-entry-exists",
  SETTING_LIST_FULL: "setting-list-full",
  DAILY_CAP_INVALID: "daily-cap-invalid",
  DRAFT_DEBOUNCE_INVALID: "draft-debounce-invalid",
  TRIGGER_CONDITIONS_INVALID: "trigger-conditions-invalid",
  LINK_FETCH_INVALID: "link-fetch-invalid",
  ATTACHMENT_LIMITS_INVALID: "attachment-limits-invalid",
  RETENTION_DAYS_INVALID: "retention-days-invalid",
  SETTINGS_PASSPHRASE_REQUIRED: "settings-passphrase-required",
  SETTINGS_PASSPHRASE_WRONG: "settings-passphrase-wrong",
  SETTINGS_PASSPHRASE_LOCKED: "settings-passphrase-locked",
  CONNECTION_SECRET_INVALID: "connection-secret-invalid",
  CONNECTION_SITE_INVALID: "connection-site-invalid",
  CONNECTION_EMAIL_INVALID: "connection-email-invalid",
  JIRA_LINK_HOSTS_INVALID: "jira-link-hosts-invalid",
  TRACKER_INVALID: "tracker-invalid",
  TRACKER_NOT_CONNECTED: "tracker-not-connected",
  TRACKER_CONFLICT: "tracker-conflict",
  SETTINGS_KEY_UNAVAILABLE: "settings-key-unavailable",
  PROVIDER_NOT_CONNECTED: "provider-not-connected",
  MODEL_REFRESH_TOO_SOON: "model-refresh-too-soon",
  GENERATOR_MODEL_INVALID: "generator-model-invalid",
  MODEL_NOT_LISTED: "model-not-listed",
  REVIEW_DISPATCH_DISABLED: "review-dispatch-disabled",
  CLI_PROVIDERS_UNAVAILABLE: "cli-providers-unavailable",
  DETAIL_CONCURRENCY_INVALID: "detail-concurrency-invalid",
  HUGE_SPAN_RATIO_INVALID: "huge-span-ratio-invalid",
  GENERATOR_TIMEOUT_INVALID: "generator-timeout-invalid",
  GITHUB_UNAVAILABLE: "github-unavailable",
  ARTIFACT_UNREADABLE: "artifact-unreadable",
  INTERNAL_ERROR: "internal-error",
} as const;
export type ApiErrorCode = ValueOf<typeof ApiErrorCodes>;

/** The wire shape. `error` is the English line composed server-side. */
export interface ApiErrorBody {
  readonly error: string;
  readonly code: ApiErrorCode;
}

const WIRE_CODES: ReadonlySet<string> = new Set(Object.values(ApiErrorCodes));

function isApiErrorCode(value: string): value is ApiErrorCode {
  return WIRE_CODES.has(value);
}

/**
 * The one reader of a wire error body: `{ error, code }` when `body` carries
 * a string line and a code in the vocabulary, else `undefined`. Tolerant by
 * design, a proxy error page or an unknown code is no body at all.
 */
export function parseApiErrorBody(body: unknown): ApiErrorBody | undefined {
  if (typeof body !== "object" || body === null) {
    return undefined;
  }
  const hasFields = "error" in body && "code" in body;
  if (!hasFields) {
    return undefined;
  }

  const { error, code } = body;
  const isWireBody = typeof error === "string" && typeof code === "string";
  const isApiErrorBody = isWireBody && isApiErrorCode(code);
  if (!isApiErrorBody) {
    return undefined;
  }
  return { error, code };
}

// 1:1, so a code needing two statuses is two codes.
export const ApiErrorStatusByCode = {
  [ApiErrorCodes.UNAUTHORIZED]: HttpStatuses.UNAUTHORIZED,
  [ApiErrorCodes.SIGNED_OUT]: HttpStatuses.UNAUTHORIZED,
  [ApiErrorCodes.INVALID_SIGNATURE]: HttpStatuses.UNAUTHORIZED,
  [ApiErrorCodes.FORBIDDEN]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.GITHUB_PERMISSION]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.SCOPE_EXCEEDED]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.HUMAN_ONLY]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.NO_REPO_WRITE_ACCESS]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.REPO_ADMIN_ONLY]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.OPERATOR_ONLY]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.SIGN_IN_TOO_OLD]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.ATTACHMENTS_DISABLED]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.ATTACHMENTS_ADMIN_ONLY]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.NOT_FOUND]: HttpStatuses.NOT_FOUND,
  [ApiErrorCodes.INVALID_REQUEST]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.ATTACHMENT_UNSUPPORTED_TYPE]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.NOT_A_PR_URL]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.SIGN_IN_FAILED]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.ACCOUNT_NOT_ALLOWED]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.REQUEST_TOO_LARGE]: HttpStatuses.PAYLOAD_TOO_LARGE,
  [ApiErrorCodes.DIFF_TOO_LARGE]: HttpStatuses.PAYLOAD_TOO_LARGE,
  [ApiErrorCodes.DIFF_FETCH_TIMEOUT]: HttpStatuses.GATEWAY_TIMEOUT,
  [ApiErrorCodes.FILE_NOT_FOUND]: HttpStatuses.NOT_FOUND,
  [ApiErrorCodes.FILE_TOO_LARGE]: HttpStatuses.PAYLOAD_TOO_LARGE,
  [ApiErrorCodes.FILE_NOT_TEXT]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.MEDIA_TOO_LARGE]: HttpStatuses.PAYLOAD_TOO_LARGE,
  [ApiErrorCodes.MEDIA_STREAMS_BUSY]: HttpStatuses.SERVICE_UNAVAILABLE,
  [ApiErrorCodes.THUMBNAILS_BUSY]: HttpStatuses.SERVICE_UNAVAILABLE,
  [ApiErrorCodes.DRAFT_ALREADY_PUBLISHED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.DRAFT_ANCHOR_ORPHANED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.DRAFT_LIMIT_REACHED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.SESSION_RECORD_LIMIT_REACHED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.SAVED_ITEM_CHANGED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.DRAFT_PUBLISH_PENDING]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.DRAFT_PUBLISH_IN_DOUBT]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.ATTACHMENT_LIMIT_REACHED]: HttpStatuses.TOO_MANY_REQUESTS,
  [ApiErrorCodes.PENDING_REVIEW_HELD]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.REVIEW_NOT_DELIVERED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.REVIEW_PREVIEW_EXPIRED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.REVIEW_ALREADY_DELIVERED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.REVIEW_DELIVERY_UNCONFIRMED]: HttpStatuses.BAD_GATEWAY,
  [ApiErrorCodes.EXPLANATION_ESTIMATE_EXPIRED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.PR_CHANGED_SINCE_READ]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.PR_REWRITTEN_SINCE_READ]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.GENERATION_RUNNING]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.GENERATION_NOT_REGENERABLE]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.SETTING_CHANGED_SINCE_READ]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.SETTING_ENTRY_EXISTS]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.SETTING_LIST_FULL]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.DAILY_CAP_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.DRAFT_DEBOUNCE_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.TRIGGER_CONDITIONS_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.LINK_FETCH_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.ATTACHMENT_LIMITS_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.RETENTION_DAYS_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG]: HttpStatuses.FORBIDDEN,
  [ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED]: HttpStatuses.TOO_MANY_REQUESTS,
  [ApiErrorCodes.CONNECTION_SECRET_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.CONNECTION_SITE_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.CONNECTION_EMAIL_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.JIRA_LINK_HOSTS_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.TRACKER_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.TRACKER_NOT_CONNECTED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.TRACKER_CONFLICT]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE]: HttpStatuses.INTERNAL_SERVER_ERROR,
  [ApiErrorCodes.PROVIDER_NOT_CONNECTED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.MODEL_REFRESH_TOO_SOON]: HttpStatuses.TOO_MANY_REQUESTS,
  [ApiErrorCodes.GENERATOR_MODEL_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.MODEL_NOT_LISTED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.REVIEW_DISPATCH_DISABLED]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE]: HttpStatuses.CONFLICT,
  [ApiErrorCodes.DETAIL_CONCURRENCY_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.HUGE_SPAN_RATIO_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.GENERATOR_TIMEOUT_INVALID]: HttpStatuses.BAD_REQUEST,
  [ApiErrorCodes.GITHUB_UNAVAILABLE]: HttpStatuses.BAD_GATEWAY,
  [ApiErrorCodes.ARTIFACT_UNREADABLE]: HttpStatuses.INTERNAL_SERVER_ERROR,
  [ApiErrorCodes.INTERNAL_ERROR]: HttpStatuses.INTERNAL_SERVER_ERROR,
} as const satisfies Record<ApiErrorCode, HttpStatus>;

/**
 * The English line the API sends on the wire.
 * `apps/cli/test/wire-pin.test.ts` pins the catalog's `errors.<code>` equal to
 * it, so the two cannot drift.
 */
export const ApiErrorEnglishByCode = {
  [ApiErrorCodes.UNAUTHORIZED]: "unauthorized",
  [ApiErrorCodes.SIGNED_OUT]: "signed out",
  [ApiErrorCodes.INVALID_SIGNATURE]: "invalid signature",
  [ApiErrorCodes.FORBIDDEN]: "forbidden",
  [ApiErrorCodes.GITHUB_PERMISSION]: "github-permission",
  [ApiErrorCodes.SCOPE_EXCEEDED]:
    "this credential's scope does not allow this operation",
  [ApiErrorCodes.HUMAN_ONLY]: "only a signed-in reviewer can do this",
  [ApiErrorCodes.NO_REPO_WRITE_ACCESS]:
    "your GitHub account cannot write to this repository",
  [ApiErrorCodes.REPO_ADMIN_ONLY]:
    "only a repository admin can delete a pull request's briefs",
  [ApiErrorCodes.OPERATOR_ONLY]:
    "only an operator of this instance can do this",
  [ApiErrorCodes.SIGN_IN_TOO_OLD]:
    "saving a setting needs a sign-in from the last 15 minutes",
  [ApiErrorCodes.ATTACHMENTS_DISABLED]:
    "attachments are disabled for this repository",
  [ApiErrorCodes.ATTACHMENTS_ADMIN_ONLY]:
    "only a repository admin can delete its attachment branch",
  [ApiErrorCodes.NOT_FOUND]: "not found",
  [ApiErrorCodes.INVALID_REQUEST]: "invalid request",
  [ApiErrorCodes.ATTACHMENT_UNSUPPORTED_TYPE]:
    "attachment type is not supported",
  [ApiErrorCodes.NOT_A_PR_URL]: "not a pr url",
  [ApiErrorCodes.SIGN_IN_FAILED]: "sign-in failed",
  [ApiErrorCodes.ACCOUNT_NOT_ALLOWED]:
    "this github account is not allowed on this instance",
  [ApiErrorCodes.REQUEST_TOO_LARGE]: "request body too large",
  [ApiErrorCodes.DIFF_TOO_LARGE]: "diff too large to render",
  [ApiErrorCodes.DIFF_FETCH_TIMEOUT]: "github did not render the diff in time",
  [ApiErrorCodes.FILE_NOT_FOUND]: "file not found at this commit",
  [ApiErrorCodes.FILE_TOO_LARGE]: "file too large to expand",
  [ApiErrorCodes.FILE_NOT_TEXT]: "file is not utf-8 text",
  [ApiErrorCodes.MEDIA_TOO_LARGE]:
    "media file is larger than this server streams",
  [ApiErrorCodes.MEDIA_STREAMS_BUSY]:
    "too many media streams are open, try again shortly",
  [ApiErrorCodes.THUMBNAILS_BUSY]:
    "too many thumbnails are being made, try again shortly",
  [ApiErrorCodes.DRAFT_ALREADY_PUBLISHED]:
    "this draft has already been published to github",
  [ApiErrorCodes.DRAFT_ANCHOR_ORPHANED]:
    "this review holds a comment whose anchor no longer points at any code",
  [ApiErrorCodes.DRAFT_LIMIT_REACHED]:
    "this review already holds as many unposted comments as it can carry",
  [ApiErrorCodes.SESSION_RECORD_LIMIT_REACHED]:
    "this review already holds a record for every item in the brief",
  [ApiErrorCodes.SAVED_ITEM_CHANGED]:
    "this saved item changed since it was read",
  [ApiErrorCodes.DRAFT_PUBLISH_PENDING]:
    "this comment is being posted to github",
  [ApiErrorCodes.DRAFT_PUBLISH_IN_DOUBT]:
    "this comment may have reached github, which could not be confirmed",
  [ApiErrorCodes.ATTACHMENT_LIMIT_REACHED]:
    "attachment limit reached, try again later",
  [ApiErrorCodes.PENDING_REVIEW_HELD]:
    "an unsubmitted review of yours is open on GitHub for this pull request",
  [ApiErrorCodes.REVIEW_NOT_DELIVERED]:
    "this review was not submitted to github, preview it again",
  [ApiErrorCodes.REVIEW_PREVIEW_EXPIRED]:
    "this review preview has expired, preview it again",
  [ApiErrorCodes.REVIEW_ALREADY_DELIVERED]:
    "your earlier review of this pull request did reach github",
  [ApiErrorCodes.REVIEW_DELIVERY_UNCONFIRMED]:
    "github could not confirm whether this review was submitted",
  [ApiErrorCodes.EXPLANATION_ESTIMATE_EXPIRED]:
    "this estimate is no longer valid, ask for a new one",
  [ApiErrorCodes.PR_CHANGED_SINCE_READ]:
    "pull request changed since it was read",
  [ApiErrorCodes.PR_REWRITTEN_SINCE_READ]:
    "pull request was rewritten since it was read",
  [ApiErrorCodes.GENERATION_RUNNING]:
    "a brief is already generating for this push",
  [ApiErrorCodes.GENERATION_NOT_REGENERABLE]:
    "this push's brief cannot be regenerated",
  [ApiErrorCodes.SETTING_CHANGED_SINCE_READ]:
    "setting changed since it was read",
  [ApiErrorCodes.SETTING_ENTRY_EXISTS]: "this entry is already in the list",
  [ApiErrorCodes.SETTING_LIST_FULL]: "this list is full",
  [ApiErrorCodes.DAILY_CAP_INVALID]: "daily cap invalid",
  [ApiErrorCodes.DRAFT_DEBOUNCE_INVALID]: "draft wait invalid",
  [ApiErrorCodes.TRIGGER_CONDITIONS_INVALID]: "trigger conditions invalid",
  [ApiErrorCodes.LINK_FETCH_INVALID]: "link fetching invalid",
  [ApiErrorCodes.ATTACHMENT_LIMITS_INVALID]: "attachment limits invalid",
  [ApiErrorCodes.RETENTION_DAYS_INVALID]: "retention window invalid",
  [ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED]:
    "this change needs the host passphrase",
  [ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG]: "the host passphrase is wrong",
  [ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED]:
    "too many wrong host passphrases, saves that need it are locked for 15 minutes",
  [ApiErrorCodes.CONNECTION_SECRET_INVALID]:
    "a key is 16 to 512 characters with no spaces",
  [ApiErrorCodes.CONNECTION_SITE_INVALID]:
    "a Jira site is the one name before .atlassian.net",
  [ApiErrorCodes.CONNECTION_EMAIL_INVALID]:
    "the Jira account's email is not an email address",
  [ApiErrorCodes.JIRA_LINK_HOSTS_INVALID]: "Jira link hosts invalid",
  [ApiErrorCodes.TRACKER_INVALID]: "tracker entry invalid",
  [ApiErrorCodes.TRACKER_NOT_CONNECTED]:
    "this tracker has no Connection in use",
  [ApiErrorCodes.TRACKER_CONFLICT]:
    "this tracker clashes with another tracker on the list",
  [ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE]:
    "this server has no settings key, so it cannot store a key",
  [ApiErrorCodes.PROVIDER_NOT_CONNECTED]: "this provider has no key in use",
  [ApiErrorCodes.MODEL_REFRESH_TOO_SOON]:
    "this provider was checked under a minute ago, try again shortly",
  [ApiErrorCodes.GENERATOR_MODEL_INVALID]:
    "this provider does not take that model id",
  [ApiErrorCodes.MODEL_NOT_LISTED]:
    "this model is not in the provider's stored list",
  [ApiErrorCodes.REVIEW_DISPATCH_DISABLED]:
    "publishing reviews is disabled on this instance",
  [ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE]:
    "this instance runs the shipped image, which has no cli providers",
  [ApiErrorCodes.DETAIL_CONCURRENCY_INVALID]: "detail concurrency invalid",
  [ApiErrorCodes.HUGE_SPAN_RATIO_INVALID]: "huge span ratio invalid",
  [ApiErrorCodes.GENERATOR_TIMEOUT_INVALID]: "timeout invalid",
  [ApiErrorCodes.GITHUB_UNAVAILABLE]: "github is unavailable or rate limited",
  [ApiErrorCodes.ARTIFACT_UNREADABLE]: "artifact unreadable",
  [ApiErrorCodes.INTERNAL_ERROR]: "internal error",
} as const satisfies Record<ApiErrorCode, string>;
