import { describe, expect, expectTypeOf, it } from "vitest";
import { ApiErrorCodes } from "contract";
import {
  type ApiError,
  BadGateway,
  BadRequest,
  Conflict,
  GatewayTimeout,
  Forbidden,
  InternalError,
  NotFound,
  PayloadTooLarge,
  ServiceUnavailable,
  TooManyRequests,
  Unauthorized,
  type CodeFor,
} from "./api-error";

describe("ApiError classes", () => {
  const instances: readonly ApiError[] = [
    new BadRequest(),
    new BadRequest(ApiErrorCodes.NOT_A_PR_URL),
    new BadRequest(ApiErrorCodes.SIGN_IN_FAILED),
    new Unauthorized(),
    new Unauthorized(ApiErrorCodes.SIGNED_OUT),
    new Unauthorized(ApiErrorCodes.INVALID_SIGNATURE),
    new Forbidden(),
    new Forbidden(ApiErrorCodes.GITHUB_PERMISSION),
    new Forbidden(ApiErrorCodes.SCOPE_EXCEEDED),
    new Forbidden(ApiErrorCodes.HUMAN_ONLY),
    new Forbidden(ApiErrorCodes.NO_REPO_WRITE_ACCESS),
    new Forbidden(ApiErrorCodes.REPO_ADMIN_ONLY),
    new Forbidden(ApiErrorCodes.OPERATOR_ONLY),
    new Forbidden(ApiErrorCodes.ACCOUNT_NOT_ALLOWED),
    new Forbidden(ApiErrorCodes.ATTACHMENTS_DISABLED),
    new Forbidden(ApiErrorCodes.ATTACHMENTS_ADMIN_ONLY),
    new Forbidden(ApiErrorCodes.SIGN_IN_TOO_OLD),
    new NotFound(),
    new Conflict(ApiErrorCodes.DRAFT_ALREADY_PUBLISHED),
    new Conflict(ApiErrorCodes.DRAFT_ANCHOR_ORPHANED),
    new Conflict(ApiErrorCodes.DRAFT_LIMIT_REACHED),
    new Conflict(ApiErrorCodes.SESSION_RECORD_LIMIT_REACHED),
    new Conflict(ApiErrorCodes.SAVED_ITEM_CHANGED),
    new Conflict(ApiErrorCodes.DRAFT_PUBLISH_PENDING),
    new Conflict(ApiErrorCodes.DRAFT_PUBLISH_IN_DOUBT),
    new Conflict(ApiErrorCodes.PENDING_REVIEW_HELD),
    new Conflict(ApiErrorCodes.REVIEW_NOT_DELIVERED),
    new Conflict(ApiErrorCodes.REVIEW_PREVIEW_EXPIRED),
    new Conflict(ApiErrorCodes.REVIEW_ALREADY_DELIVERED),
    new BadGateway(ApiErrorCodes.REVIEW_DELIVERY_UNCONFIRMED),
    new Conflict(ApiErrorCodes.EXPLANATION_ESTIMATE_EXPIRED),
    new Conflict(ApiErrorCodes.PR_CHANGED_SINCE_READ),
    new Conflict(ApiErrorCodes.PR_REWRITTEN_SINCE_READ),
    new Conflict(ApiErrorCodes.GENERATION_RUNNING),
    new Conflict(ApiErrorCodes.GENERATION_NOT_REGENERABLE),
    new Conflict(ApiErrorCodes.SETTING_CHANGED_SINCE_READ),
    new Conflict(ApiErrorCodes.SETTING_ENTRY_EXISTS),
    new Conflict(ApiErrorCodes.SETTING_LIST_FULL),
    new BadRequest(ApiErrorCodes.DAILY_CAP_INVALID),
    new BadRequest(ApiErrorCodes.DRAFT_DEBOUNCE_INVALID),
    new BadRequest(ApiErrorCodes.TRIGGER_CONDITIONS_INVALID),
    new BadRequest(ApiErrorCodes.LINK_FETCH_INVALID),
    new BadRequest(ApiErrorCodes.ATTACHMENT_LIMITS_INVALID),
    new BadRequest(ApiErrorCodes.RETENTION_DAYS_INVALID),
    new BadRequest(ApiErrorCodes.CONNECTION_SECRET_INVALID),
    new BadRequest(ApiErrorCodes.CONNECTION_SITE_INVALID),
    new BadRequest(ApiErrorCodes.CONNECTION_EMAIL_INVALID),
    new BadRequest(ApiErrorCodes.JIRA_LINK_HOSTS_INVALID),
    new BadRequest(ApiErrorCodes.TRACKER_INVALID),
    new Conflict(ApiErrorCodes.TRACKER_NOT_CONNECTED),
    new Conflict(ApiErrorCodes.TRACKER_CONFLICT),
    new InternalError(ApiErrorCodes.SETTINGS_KEY_UNAVAILABLE),
    new Conflict(ApiErrorCodes.PROVIDER_NOT_CONNECTED),
    new TooManyRequests(ApiErrorCodes.MODEL_REFRESH_TOO_SOON),
    new BadRequest(ApiErrorCodes.GENERATOR_MODEL_INVALID),
    new Conflict(ApiErrorCodes.MODEL_NOT_LISTED),
    new Conflict(ApiErrorCodes.REVIEW_DISPATCH_DISABLED),
    new Conflict(ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE),
    new BadRequest(ApiErrorCodes.DETAIL_CONCURRENCY_INVALID),
    new BadRequest(ApiErrorCodes.HUGE_SPAN_RATIO_INVALID),
    new BadRequest(ApiErrorCodes.GENERATOR_TIMEOUT_INVALID),
    new Forbidden(ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED),
    new Forbidden(ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG),
    new TooManyRequests(ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED),
    new PayloadTooLarge(ApiErrorCodes.REQUEST_TOO_LARGE),
    new PayloadTooLarge(ApiErrorCodes.DIFF_TOO_LARGE),
    new GatewayTimeout(ApiErrorCodes.DIFF_FETCH_TIMEOUT),
    new NotFound(ApiErrorCodes.FILE_NOT_FOUND),
    new PayloadTooLarge(ApiErrorCodes.FILE_TOO_LARGE),
    new BadRequest(ApiErrorCodes.FILE_NOT_TEXT),
    new PayloadTooLarge(ApiErrorCodes.MEDIA_TOO_LARGE),
    new ServiceUnavailable(ApiErrorCodes.MEDIA_STREAMS_BUSY),
    new ServiceUnavailable(ApiErrorCodes.THUMBNAILS_BUSY),
    new BadRequest(ApiErrorCodes.ATTACHMENT_UNSUPPORTED_TYPE),
    new TooManyRequests(ApiErrorCodes.ATTACHMENT_LIMIT_REACHED),
    new InternalError(),
    new InternalError(ApiErrorCodes.ARTIFACT_UNREADABLE),
    new BadGateway(ApiErrorCodes.GITHUB_UNAVAILABLE),
  ];

  it("covers every code with exactly one class instance", () => {
    const codes = instances.map((e) => e.code).toSorted();
    expect(codes).toEqual(Object.values(ApiErrorCodes).toSorted());
  });

  it("message is the code, name is the class", () => {
    const err = new NotFound();
    expect(err.message).toBe("not-found");
    expect(err.name).toBe("NotFound");
  });

  it("CodeFor pins class-code agreement at the type level", () => {
    expectTypeOf<CodeFor<404>>().toEqualTypeOf<
      "not-found" | "file-not-found"
    >();
    expectTypeOf<CodeFor<401>>().toEqualTypeOf<
      "unauthorized" | "signed-out" | "invalid-signature"
    >();
    // @ts-expect-error, a 403 code cannot construct a NotFound
    void new NotFound(ApiErrorCodes.FORBIDDEN);
    // @ts-expect-error, a class takes its code and nothing else
    void new NotFound(ApiErrorCodes.NOT_FOUND, { detail: "x" });
  });
});
