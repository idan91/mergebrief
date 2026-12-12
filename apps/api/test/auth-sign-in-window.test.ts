// A sign-in started for the separate window: the start marks it in a host
// cookie, and the callback ends it on the small end page for every outcome,
// never on an app page.
import {
  SEPARATE_SIGN_IN_WINDOW,
  SIGN_IN_END_PATH,
  SIGN_IN_OUTCOME_PARAM,
  SIGN_IN_WINDOW_PARAM,
  SignInOutcomes,
  type SignInOutcome,
} from "contract";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import { testLogger } from "./logging";
import { SECRET, buildAuthDeps, createKeyProvider } from "./fixtures";
import {
  LISTED_REVIEWER_DEPS,
  UNUSED_INSTALLATION_DEPS,
  makeTokenSuccess,
  stubGitHub,
} from "./reviewer-github";
import { ACCESS_TOKEN, REFRESH_TOKEN } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const WINDOW_COOKIE = "__Host-mergebrief_oauth_window";
const STATE_COOKIE = "__Host-mergebrief_oauth_state";
const RETURN_COOKIE = "__Host-mergebrief_oauth_return";
const SESSION_COOKIE = "__Host-mergebrief_session";
const STATE = "matching-state-nonce";
const WINDOW_COOKIES = `${STATE_COOKIE}=${STATE}; ${WINDOW_COOKIE}=${SEPARATE_SIGN_IN_WINDOW}`;

function findSetCookie(res: Response, name: string): string | undefined {
  return res.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`));
}

function buildEndLocation(outcome: SignInOutcome): string {
  const search = new URLSearchParams({ [SIGN_IN_OUTCOME_PARAM]: outcome });
  return `${SIGN_IN_END_PATH}?${search.toString()}`;
}

describe("sign-in in the separate window", () => {
  const harness = registerSharedPglite();
  let app: ApiApp;

  beforeEach(() => {
    app = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildAuthDeps(createKeyProvider()),
      ...UNUSED_INSTALLATION_DEPS,
      ...LISTED_REVIEWER_DEPS,
    });
  });

  it("a start for the separate window marks it in a host cookie", async () => {
    const search = new URLSearchParams({
      [SIGN_IN_WINDOW_PARAM]: SEPARATE_SIGN_IN_WINDOW,
    });

    const res = await app.request(`/api/auth/github?${search.toString()}`);

    expect(res.status).toBe(302);
    const windowCookie = findSetCookie(res, WINDOW_COOKIE);
    expect(windowCookie).toContain(
      `${WINDOW_COOKIE}=${SEPARATE_SIGN_IN_WINDOW}`,
    );
    expect(windowCookie).toContain("Max-Age=600");
    expect(windowCookie).toContain("HttpOnly");
    expect(windowCookie).toContain("Secure");
    expect(windowCookie).toContain("Path=/");
  });

  it("a same-tab start clears the mark an earlier start left", async () => {
    const res = await app.request("/api/auth/github", {
      headers: { Cookie: `${WINDOW_COOKIE}=${SEPARATE_SIGN_IN_WINDOW}` },
    });

    expect(findSetCookie(res, WINDOW_COOKIE)).toMatch(/Max-Age=0/i);
  });

  it("a signed-in callback ends on the end page, not the stored path", async () => {
    stubGitHub({ token: makeTokenSuccess(ACCESS_TOKEN, REFRESH_TOKEN) });

    const res = await app.request(
      `/api/auth/github/callback?code=thecode&state=${STATE}`,
      {
        headers: { Cookie: `${WINDOW_COOKIES}; ${RETURN_COOKIE}=%2Fsettings` },
      },
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      buildEndLocation(SignInOutcomes.SIGNED_IN),
    );
    expect(findSetCookie(res, SESSION_COOKIE)).toBeDefined();
    expect(findSetCookie(res, WINDOW_COOKIE)).toMatch(/Max-Age=0/i);
  });

  it("a failed callback ends on the end page with its reason", async () => {
    stubGitHub({
      token: makeTokenSuccess(ACCESS_TOKEN, REFRESH_TOKEN),
      userStatus: 401,
    });

    const res = await app.request(
      `/api/auth/github/callback?code=thecode&state=${STATE}`,
      { headers: { Cookie: WINDOW_COOKIES } },
    );

    expect(res.headers.get("location")).toBe(
      buildEndLocation(SignInOutcomes.GITHUB_UNAVAILABLE),
    );
    expect(findSetCookie(res, SESSION_COOKIE)).toBeUndefined();
  });

  it("a mismatched state ends on the end page as a failed sign-in", async () => {
    const res = await app.request(
      "/api/auth/github/callback?code=thecode&state=another-state",
      { headers: { Cookie: WINDOW_COOKIES } },
    );

    expect(res.headers.get("location")).toBe(
      buildEndLocation(SignInOutcomes.SIGN_IN_FAILED),
    );
  });

  it("a sign-in cancelled on GitHub ends on the end page as cancelled", async () => {
    const res = await app.request(
      `/api/auth/github/callback?error=access_denied&state=${STATE}`,
      { headers: { Cookie: WINDOW_COOKIES } },
    );

    expect(res.headers.get("location")).toBe(
      buildEndLocation(SignInOutcomes.CANCELLED),
    );
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
