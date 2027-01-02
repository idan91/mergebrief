// The composed catalog: composing the app is what registers every
// operation. The registry must match the operation table row for row, every
// mounted endpoint must be registered, and each operation's policy is pinned
// here as the reviewed record of what the router refuses.
import {
  ProductActionIds,
  ProductOperations,
  ProductQueryIds,
  type ProductOperationId,
} from "contract";
import { beforeAll, describe, expect, expectTypeOf, it } from "vitest";
import { HttpMethods } from "types";
import { productOperationRegistry } from "../src/product-operations/registry";
import { SESSION_COOKIE } from "../src/routes/auth/session/consts";
import type {
  OperationPolicy,
  ProductOperationDescriptor,
} from "../src/product-operations/types";
import { createApp, type ApiApp } from "../src/index";
import { buildAuthDeps, createKeyProvider, SECRET } from "./fixtures";
import { testLogger } from "./logging";
import { UNUSED_INSTALLATION_DEPS } from "./reviewer-github";
import { registerSharedPglite } from "./shared-pglite";
import { seedSignIn } from "./sign-in";

type PolicyFlag = keyof OperationPolicy;

const POLICY_FLAGS = [
  "browserSessionOnly",
  "requiresOperator",
  "requiresPushAccess",
  "requiresInstallation",
  "requiresStoredPullRequest",
] as const satisfies readonly PolicyFlag[];

function readPolicyFlags(
  descriptor: ProductOperationDescriptor,
): readonly PolicyFlag[] {
  return POLICY_FLAGS.filter((flag) => descriptor[flag]);
}

// The policy every operation declares, by id: only the flags it sets. The
// table holds kind, classification and path; this pins who may call it.
const EXPECTED_POLICY = {
  [ProductActionIds.ADD_ALLOWED_ACCOUNT]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.ADD_ALLOWED_PERSON]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.ADDRESS_RISK]: [
    "browserSessionOnly",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.ARCHIVE_PULL]: ["requiresStoredPullRequest"],
  [ProductActionIds.CREATE_DRAFT_COMMENT]: ["requiresStoredPullRequest"],
  [ProductActionIds.CREATE_INLINE_COMMENT]: ["requiresStoredPullRequest"],
  [ProductActionIds.DELETE_DRAFT_COMMENT]: [
    "browserSessionOnly",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.DELETE_OWN_PULL]: ["browserSessionOnly"],
  [ProductActionIds.DELETE_PULL]: [
    "browserSessionOnly",
    "requiresInstallation",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.DISMISS_RISK]: [
    "browserSessionOnly",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.DISMISS_VERSION_NOTICE]: ["browserSessionOnly"],
  [ProductQueryIds.FIND_ALLOWED_PERSON]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.GENERATE_BRIEF]: [],
  [ProductQueryIds.LIST_ALLOWED_ACCOUNT_CANDIDATES]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.LIST_COLLABORATORS]: [
    "requiresPushAccess",
    "requiresInstallation",
  ],
  [ProductQueryIds.LIST_INBOX]: [],
  [ProductQueryIds.LIST_LOCAL_BRIEFS]: [],
  [ProductQueryIds.LIST_PROVIDER_MODELS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.LIST_REPOS]: [],
  [ProductQueryIds.LIST_TOKENS]: [],
  [ProductActionIds.MARK_CHUNK_READ]: ["requiresStoredPullRequest"],
  [ProductActionIds.MARK_CHUNK_UNREAD]: ["requiresStoredPullRequest"],
  [ProductActionIds.MARK_READY]: ["requiresStoredPullRequest"],
  [ProductActionIds.MINT_TOKEN]: [],
  [ProductActionIds.PURGE_ATTACHMENTS]: [
    "browserSessionOnly",
    "requiresInstallation",
  ],
  [ProductQueryIds.READ_ALLOWED_LISTS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.READ_ATTACHMENT]: [],
  [ProductQueryIds.READ_CONNECTIONS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.READ_TRACKERS]: ["browserSessionOnly", "requiresOperator"],
  [ProductQueryIds.READ_COMMITTED_FILE]: [],
  [ProductQueryIds.READ_TRIGGER_CONDITIONS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.LIST_TRIGGER_CONDITION_PULLS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.TRY_TRIGGER_CONDITIONS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.LIST_VIDEO_ASSETS]: [],
  [ProductQueryIds.READ_BRIEF]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_BRIEF_CONTEXT]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_BRIEF_LAYOUT]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_PLANNED_GROUPS]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_CAPABILITIES]: [],
  [ProductQueryIds.READ_CONVERSATION]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_DELTA]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_DIFF]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_FILE_RANGE]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_GENERATION_CLAIMS]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_EXPLANATION_POLICY]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.READ_INSTANCE_CONFIG]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.READ_LOCAL_BRIEF]: [],
  [ProductQueryIds.READ_LOCAL_BRIEF_DIFFS]: [],
  [ProductQueryIds.READ_LOCAL_COMPARISON_MARKS]: [],
  [ProductQueryIds.READ_LOCAL_REVISION_NARRATIVE]: [],
  [ProductQueryIds.READ_MARKS]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_NARRATIVE]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_PULL]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_SHARED_SPAN]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_SAVED_ITEMS]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_REVIEW_SESSION]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_SPEND]: ["requiresOperator"],
  [ProductQueryIds.READ_STACK]: ["requiresStoredPullRequest"],
  [ProductQueryIds.RESOLVE_MENTION_TARGETS]: [],
  [ProductQueryIds.SEARCH_MENTION_SUGGESTIONS]: [],
  [ProductActionIds.REANCHOR_DRAFT_COMMENT]: [
    "browserSessionOnly",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.RECLASSIFY_GROUP]: ["requiresStoredPullRequest"],
  [ProductActionIds.REFRESH_PROVIDER_MODELS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.REGENERATE_BRIEF]: [
    "requiresPushAccess",
    "requiresInstallation",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.REMOVE_ALLOWED_ACCOUNT]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.REMOVE_ALLOWED_PERSON]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.REOPEN_RISK]: [
    "browserSessionOnly",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.REMOVE_CONNECTION]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.REPLY_TO_COMMENT]: ["requiresStoredPullRequest"],
  [ProductActionIds.RESOLVE_THREAD]: ["requiresStoredPullRequest"],
  [ProductActionIds.REVOKE_SESSIONS]: [],
  [ProductActionIds.REVOKE_TOKEN]: [],
  [ProductActionIds.SAVE_CONNECTION]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_EXPLANATION_POLICY]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_DAILY_CAP]: ["browserSessionOnly", "requiresOperator"],
  [ProductActionIds.SET_DRAFT_DEBOUNCE]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_DETAIL_CONCURRENCY]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_FORCE_MULTI_CALL]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_FULL_REGENERATION]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_GENERATOR]: ["browserSessionOnly", "requiresOperator"],
  [ProductActionIds.SET_HARD_TIMEOUT]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_HUGE_SPAN_RATIO]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_INACTIVITY_TIMEOUT]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_KILL_GRACE]: ["browserSessionOnly", "requiresOperator"],
  [ProductActionIds.SET_LINK_FETCH]: ["browserSessionOnly", "requiresOperator"],
  [ProductActionIds.SET_JIRA_LINK_HOSTS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.ADD_TRACKER]: ["browserSessionOnly", "requiresOperator"],
  [ProductActionIds.CHANGE_TRACKER]: ["browserSessionOnly", "requiresOperator"],
  [ProductActionIds.REMOVE_TRACKER]: ["browserSessionOnly", "requiresOperator"],
  [ProductActionIds.SET_ATTACHMENT_LIMITS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_PULL_REQUEST_RETENTION]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_AUDIT_RETENTION]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_UPDATE_CHECK]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_REVISION_NARRATIVE]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductActionIds.SET_SAVED_ITEM]: ["requiresStoredPullRequest"],
  [ProductActionIds.CLEAR_SAVED_ITEM]: ["requiresStoredPullRequest"],
  [ProductActionIds.SET_REVIEW_OUTCOME]: ["requiresStoredPullRequest"],
  [ProductActionIds.SET_TRIGGER_CONDITIONS]: [
    "browserSessionOnly",
    "requiresOperator",
  ],
  [ProductQueryIds.READ_REVIEW_ATTEMPT]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_EXPLANATION]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_EXPLANATION_HISTORY]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_EXPLANATION_EVIDENCE]: ["requiresStoredPullRequest"],
  [ProductQueryIds.ESTIMATE_EXPLANATION]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_EXPLANATION_REQUEST]: ["requiresStoredPullRequest"],
  [ProductQueryIds.READ_SHARED_REVIEWS]: ["requiresStoredPullRequest"],
  [ProductActionIds.PREVIEW_REVIEW]: ["requiresStoredPullRequest"],
  [ProductActionIds.REQUEST_EXPLANATION]: ["requiresStoredPullRequest"],
  [ProductActionIds.CONFIRM_REVIEW]: ["requiresStoredPullRequest"],
  [ProductActionIds.SUBMIT_REVIEW]: ["requiresStoredPullRequest"],
  [ProductActionIds.UNARCHIVE_PULL]: ["requiresStoredPullRequest"],
  [ProductActionIds.TURN_ON_GENERATE_EVERY_PUSH]: [
    "browserSessionOnly",
    "requiresPushAccess",
    "requiresInstallation",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.TURN_OFF_GENERATE_EVERY_PUSH]: [
    "browserSessionOnly",
    "requiresPushAccess",
    "requiresInstallation",
    "requiresStoredPullRequest",
  ],
  [ProductActionIds.UNRESOLVE_THREAD]: ["requiresStoredPullRequest"],
  [ProductActionIds.UPDATE_DRAFT_COMMENT]: ["requiresStoredPullRequest"],
  [ProductActionIds.UPLOAD_ATTACHMENT]: ["requiresInstallation"],
} as const satisfies Record<ProductOperationId, readonly PolicyFlag[]>;

/** Endpoints that are deliberately not Product Operations. */
const EXEMPT_ENDPOINTS = new Set([
  "GET /api/auth/github",
  "GET /api/auth/github/callback",
  "POST /api/auth/logout",
  "GET /api/auth/session",
  "GET /api/version",
  "POST /api/webhooks/github",
]);

const CROSS_SITE_HEADERS = {
  "sec-fetch-site": "cross-site",
  origin: "https://evil.example.test",
} as const;

/** What a cross-site cookie request gets from each exempt unsafe endpoint. */
const EXEMPT_CROSS_SITE_REFUSALS = {
  "POST /api/auth/logout": 403,
  "POST /api/webhooks/github": 401,
};

function splitEndpoint(endpoint: string): [method: string, path: string] {
  const [method = "", path = ""] = endpoint.split(" ");
  return [method, path];
}

describe("product operation catalog", () => {
  const harness = registerSharedPglite();
  const keyProvider = createKeyProvider();
  let app: ApiApp;
  beforeAll(() => {
    app = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildAuthDeps(keyProvider),
      ...UNUSED_INSTALLATION_DEPS,
    });
  });

  it("lists every policy flag the router declares", () => {
    expectTypeOf<
      Exclude<PolicyFlag, (typeof POLICY_FLAGS)[number]>
    >().toEqualTypeOf<never>();
  });

  it("registers every operation with its pinned policy", () => {
    const registered = Object.fromEntries(
      productOperationRegistry
        .list()
        .map((descriptor) => [descriptor.id, readPolicyFlags(descriptor)]),
    );

    expect(registered).toEqual(EXPECTED_POLICY);
  });

  it("registers every operation table row at the row's own endpoint", () => {
    const registered = Object.fromEntries(
      productOperationRegistry
        .list()
        .map((descriptor) => [descriptor.id, descriptor.endpoint]),
    );
    const fromTable = Object.fromEntries(
      Object.entries(ProductOperations).map(([id, row]) => [
        id,
        `${row.method} ${row.path}`,
      ]),
    );
    expect(registered).toEqual(fromTable);
  });

  it("every non-exempt endpoint is registered: the derived backstop", () => {
    const mounted = app.routes
      .filter((route) => route.method !== "ALL")
      .map((route) => `${route.method} ${route.path}`)
      .filter((endpoint) => !EXEMPT_ENDPOINTS.has(endpoint));
    // The mounted surface (minus the ADR-listed exempt set) must equal the
    // registry's stamped endpoints EXACTLY: an unregistered route or a
    // stamped path that drifts from the real mount both fail here.
    expect(new Set(mounted).size).toBe(mounted.length);
    expect(mounted.toSorted()).toEqual(
      productOperationRegistry
        .list()
        .map((d) => d.endpoint)
        .toSorted(),
    );
  });

  it("every exempt unsafe endpoint refuses a cross-site cookie", async () => {
    const { cookie } = await seedSignIn(harness.handle, keyProvider);
    const unsafe = [...EXEMPT_ENDPOINTS].filter(
      (endpoint) => splitEndpoint(endpoint)[0] !== HttpMethods.GET,
    );

    const answers: Record<string, number> = {};
    for (const endpoint of unsafe) {
      const [method, path] = splitEndpoint(endpoint);
      const res = await app.request(path, {
        method,
        headers: {
          ...CROSS_SITE_HEADERS,
          Cookie: `${SESSION_COOKIE}=${cookie}`,
        },
      });
      answers[endpoint] = res.status;
    }

    expect(answers).toEqual(EXEMPT_CROSS_SITE_REFUSALS);
    const sessions = await harness.raw("select 1 from auth_session");
    expect(sessions).toHaveLength(1);
  });
});
