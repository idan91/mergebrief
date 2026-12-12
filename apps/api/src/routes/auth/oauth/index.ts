// GitHub user-to-server OAuth login. The entry sets a CSRF nonce cookie and
// redirects to GitHub; the callback verifies state, exchanges the code and
// sets the session cookie, which names the reviewer and nothing else.
//
// The callback is a browser navigation: every failure redirects home with
// `SIGN_IN_FAILURE_PARAM`, never an error body. A sign-in started for the
// separate window ends on `SIGN_IN_END_PATH` instead, whatever its outcome.
// Every cookie here is an httpOnly `__Host-` cookie; the state nonce also
// rides the Location.
import { randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { buildAuthorizationUrl, createOAuthApp } from "github";
import { z } from "zod/v4";
import {
  SEPARATE_SIGN_IN_WINDOW,
  SIGN_IN_END_PATH,
  SIGN_IN_FAILURE_PARAM,
  SIGN_IN_OUTCOME_PARAM,
  SIGN_IN_RETURN_PARAM,
  SIGN_IN_ROUND_TRIP_SECONDS,
  SIGN_IN_WINDOW_PARAM,
  SignInFailures,
  SignInOutcomes,
  type SignInFailure,
  type SignInOutcome,
} from "contract";
import type { AuthzEnv } from "../../../access/types";
import type { AuthRouteDeps } from "../session/types";
import {
  HOST_COOKIE_ATTRIBUTES,
  HOST_COOKIE_CLEAR,
  SESSION_COOKIE,
} from "../session/consts";
import { completeSignIn, revokeEndedGrants } from "./complete-sign-in";
import { returnToSchema } from "./return-to";
import { HttpStatuses } from "types/http";

const STATE_COOKIE = "__Host-mergebrief_oauth_state";
/** One per host like the state: with two tabs in flight, the last start's path wins. */
const RETURN_COOKIE = "__Host-mergebrief_oauth_return";
/** Marks a sign-in started for the separate window; one per host like the return path. */
const WINDOW_COOKIE = "__Host-mergebrief_oauth_window";
/** Entropy for the CSRF state nonce (bytes). */
const STATE_BYTES = 32;
/** What a minted state measures once base64url-encoded. */
const STATE_LENGTH = Buffer.alloc(STATE_BYTES).toString("base64url").length;
/** GitHub's callback `error` when the user cancels on the consent page. */
const ACCESS_DENIED = "access_denied";

const stateSchema = z.base64url().length(STATE_LENGTH);

const callbackQuerySchema = z.object({
  code: z.string().min(1),
  state: z.string().min(1),
});

/** Mountable oauth route; deps injected so tests pass a PGlite handle + stubs. */
export function oauthRoute(deps: AuthRouteDeps): Hono<AuthzEnv> {
  const app = new Hono<AuthzEnv>();
  const oauthApp = createOAuthApp({
    clientId: deps.auth.oauthClientId,
    clientSecret: deps.auth.oauthClientSecret,
  });

  // The host holds one state cookie, so a start while another tab's flow is
  // in flight reuses its state. The first tab back signs in; the other finds
  // the state spent and lands on a signed-in Home. The TTL restarts so the
  // later tab gets the full round-trip.
  app.get("/", (c) => {
    const inFlight = stateSchema.safeParse(getCookie(c, STATE_COOKIE));
    let state = randomBytes(STATE_BYTES).toString("base64url");
    if (inFlight.success) {
      state = inFlight.data;
    }

    setCookie(c, STATE_COOKIE, state, {
      ...HOST_COOKIE_ATTRIBUTES,
      maxAge: SIGN_IN_ROUND_TRIP_SECONDS,
    });
    storeReturnTo(c);
    storeSignInWindow(c);
    const { url } = buildAuthorizationUrl(oauthApp, {
      state,
      redirectUrl: `${deps.auth.publicBaseUrl}/api/auth/github/callback`,
    });
    return c.redirect(url, HttpStatuses.FOUND);
  });

  app.get("/callback", async (c) => {
    const stateCookie = getCookie(c, STATE_COOKIE);
    const log = c.get("logger");
    const separateWindow =
      getCookie(c, WINDOW_COOKIE) === SEPARATE_SIGN_IN_WINDOW;

    if (c.req.query("error") === ACCESS_DENIED) {
      log.debug("sign-in cancelled on GitHub");
      return redirectCancelled(c, separateWindow);
    }
    const query = callbackQuerySchema.safeParse({
      code: c.req.query("code"),
      state: c.req.query("state"),
    });
    // CSRF: the returned state must match the cookie set on the login redirect.
    const stateMatches = query.success && stateCookie === query.data.state;
    if (!stateMatches) {
      log.debug("sign-in refused: the state is missing or does not match");
      return redirectWithFailure(
        c,
        SignInFailures.SIGN_IN_FAILED,
        separateWindow,
      );
    }
    // Single-use, and only a matching callback spends it: a cancel or a stale
    // tab must not end the flow another tab shares.
    deleteCookie(c, STATE_COOKIE, HOST_COOKIE_CLEAR);
    const storedReturnTo = takeReturnCookie(c);
    takeSignInWindow(c);

    let signedIn;
    try {
      signedIn = await completeSignIn(
        deps,
        oauthApp,
        query.data,
        getCookie(c, SESSION_COOKIE),
        log,
      );
    } catch (error) {
      log.error("sign-in failed unexpectedly", { err: error });
      return redirectWithFailure(
        c,
        SignInFailures.SIGN_IN_FAILED,
        separateWindow,
      );
    }
    if (!signedIn.ok) {
      return redirectWithFailure(c, signedIn.error, separateWindow);
    }

    const { sessionToken, endedGrants } = signedIn.value;
    setCookie(c, SESSION_COOKIE, sessionToken, HOST_COOKIE_ATTRIBUTES);
    const answer = redirectSignedIn(c, storedReturnTo, separateWindow);
    revokeEndedGrants(deps, endedGrants, log);
    return answer;
  });

  return app;
}

function storeReturnTo(c: Context): void {
  const returnTo = returnToSchema.safeParse(c.req.query(SIGN_IN_RETURN_PARAM));
  if (!returnTo.success) {
    takeReturnCookie(c);
    return;
  }
  setCookie(c, RETURN_COOKIE, returnTo.data, {
    ...HOST_COOKIE_ATTRIBUTES,
    maxAge: SIGN_IN_ROUND_TRIP_SECONDS,
  });
}

function storeSignInWindow(c: Context): void {
  if (c.req.query(SIGN_IN_WINDOW_PARAM) === SEPARATE_SIGN_IN_WINDOW) {
    setCookie(c, WINDOW_COOKIE, SEPARATE_SIGN_IN_WINDOW, {
      ...HOST_COOKIE_ATTRIBUTES,
      maxAge: SIGN_IN_ROUND_TRIP_SECONDS,
    });
    return;
  }
  takeSignInWindow(c);
}

function takeSignInWindow(c: Context): void {
  if (getCookie(c, WINDOW_COOKIE) !== undefined) {
    deleteCookie(c, WINDOW_COOKIE, HOST_COOKIE_CLEAR);
  }
}

/** Clears the return cookie when the request carries one; answers its value. */
function takeReturnCookie(c: Context): string | undefined {
  const stored = getCookie(c, RETURN_COOKIE);
  if (stored !== undefined) {
    deleteCookie(c, RETURN_COOKIE, HOST_COOKIE_CLEAR);
  }
  return stored;
}

function redirectSignedIn(
  c: Context,
  storedReturnTo: string | undefined,
  separateWindow: boolean,
): Response {
  if (separateWindow) {
    return redirectToSignInEnd(c, SignInOutcomes.SIGNED_IN);
  }
  const returnTo = returnToSchema.safeParse(storedReturnTo);
  const landing = returnTo.success ? returnTo.data : "/";
  return c.redirect(landing, HttpStatuses.FOUND);
}

function redirectCancelled(c: Context, separateWindow: boolean): Response {
  if (separateWindow) {
    return redirectToSignInEnd(c, SignInOutcomes.CANCELLED);
  }
  return c.redirect("/", HttpStatuses.FOUND);
}

function redirectWithFailure(
  c: Context,
  failure: SignInFailure,
  separateWindow: boolean,
): Response {
  if (separateWindow) {
    return redirectToSignInEnd(c, failure);
  }
  const search = new URLSearchParams({ [SIGN_IN_FAILURE_PARAM]: failure });
  return c.redirect(`/?${search.toString()}`, HttpStatuses.FOUND);
}

function redirectToSignInEnd(c: Context, outcome: SignInOutcome): Response {
  const search = new URLSearchParams({ [SIGN_IN_OUTCOME_PARAM]: outcome });
  return c.redirect(
    `${SIGN_IN_END_PATH}?${search.toString()}`,
    HttpStatuses.FOUND,
  );
}
