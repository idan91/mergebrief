// The API runs as its own process on a port that is not published. The browser
// loads the page from the web server, so it calls `/api/...` on that origin.
// This module passes those calls to the API and returns the answer unchanged.
// One origin keeps the session cookie first-party and needs no CORS setup, and
// the target is `MERGEBRIEF_API_ORIGIN`, so the API can move hosts freely.
//
// Two callers: the server entry for a browser request, and the SSR branch of
// `data/apiFetch`, which forwards the viewer's cookie so a render is gated the
// same way the browser would be.
import "@tanstack/react-start/server-only";

import { BODILESS_METHODS, REQUEST_ID_HEADER } from "../request-id";

/**
 * Headers scoped to one hop: they describe the browser's connection, not this
 * one. `host` goes so fetch addresses the internal origin; `accept-encoding`
 * is replaced below. The caller-address claims go because the API records no
 * caller address and must not start trusting a client-set one. The W3C trace
 * headers go because the outgoing call injects its own context, and a
 * forwarded copy would arrive as a second, conflicting `traceparent`.
 */
const REQUEST_HEADERS_DROPPED = new Set([
  "accept-encoding",
  "baggage",
  "connection",
  "content-length",
  "forwarded",
  "host",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "traceparent",
  "tracestate",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "x-forwarded-for",
  "x-real-ip",
]);

/** The same reasoning on the way back. */
const RESPONSE_HEADERS_DROPPED = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
]);
const CONTENT_LENGTH = "content-length";
const IDENTITY_CODING = "identity";

export interface ApiTransportDeps {
  /** The trusted internal origin; never derived from request input. */
  readonly origin: string;
  readonly fetch: typeof globalThis.fetch;
  readonly logger: {
    error(msg: string, fields?: Record<string, unknown>): void;
  };
  /** Upstream budget for one request. */
  readonly timeoutMs: number;
  /** Budget for the review submit POST, which posts one thread per draft. */
  readonly submitTimeoutMs: number;
  /** Budget for an image upload POST: the bytes on a slow link, then the push. */
  readonly uploadTimeoutMs: number;
  /** Budget for an explanation's estimate and request, which read the whole diff. */
  readonly explanationStartTimeoutMs: number;
}

const REVIEW_SUBMIT_PATH =
  /^\/api\/repos\/[^/]+\/pulls\/\d+\/review(?:\/confirm)?$/;
const ATTACHMENT_UPLOAD_PATH = /^\/api\/repos\/[^/]+\/pulls\/\d+\/attachments$/;
const EXPLANATION_REQUEST_PATH =
  /^\/api\/repos\/[^/]+\/pulls\/\d+\/explanation\/requests$/;
const EXPLANATION_ESTIMATE_PATH =
  /^\/api\/repos\/[^/]+\/pulls\/\d+\/explanation\/estimate$/;

/** Four routes' upstream time grows with the payload or the diff. */
function resolveUpstreamBudget(
  request: Request,
  deps: ApiTransportDeps,
): number {
  const { pathname } = new URL(request.url);
  if (EXPLANATION_ESTIMATE_PATH.test(pathname)) {
    return deps.explanationStartTimeoutMs;
  }
  if (request.method.toUpperCase() !== "POST") {
    return deps.timeoutMs;
  }
  if (REVIEW_SUBMIT_PATH.test(pathname)) {
    return deps.submitTimeoutMs;
  }
  if (ATTACHMENT_UPLOAD_PATH.test(pathname)) {
    return deps.uploadTimeoutMs;
  }
  if (EXPLANATION_REQUEST_PATH.test(pathname)) {
    return deps.explanationStartTimeoutMs;
  }
  return deps.timeoutMs;
}

function forwardedRequestHeaders(source: Headers): Headers {
  const headers = new Headers();
  for (const [name, value] of source) {
    if (REQUEST_HEADERS_DROPPED.has(name.toLowerCase())) {
      continue;
    }
    headers.append(name, value);
  }
  // Explicit, because fetch adds one otherwise: an encoded hop would arrive
  // decoded with its `content-encoding` still attached, describing the bytes
  // wrongly on the way back.
  headers.set("accept-encoding", "identity");
  return headers;
}

/**
 * Rebuild the response headers. `Set-Cookie` is read through `getSetCookie`
 * and appended one by one: iterating a `Headers` joins repeated cookies into
 * one line, which a browser reads as a single malformed cookie. `Range`,
 * `Content-Range` and `Accept-Ranges` pass both ways untouched.
 */
function forwardedResponseHeaders(source: Headers): Headers {
  const headers = new Headers();
  for (const [name, value] of source) {
    const lower = name.toLowerCase();
    if (lower === "set-cookie") {
      continue;
    }
    if (RESPONSE_HEADERS_DROPPED.has(lower)) {
      continue;
    }
    headers.append(name, value);
  }
  for (const cookie of source.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }
  const length = readIdentityLength(source);
  if (length !== undefined) {
    headers.set(CONTENT_LENGTH, length);
  }
  return headers;
}

/**
 * The length rides back only when the hop arrived unencoded, as this proxy
 * asked: then it counts the very bytes fetch hands on, and a video piece's
 * 206 needs it. An encoded hop is decoded by fetch, so its length is wrong.
 */
function readIdentityLength(source: Headers): string | undefined {
  const coding = source.get("content-encoding") ?? IDENTITY_CODING;
  if (coding.trim().toLowerCase() !== IDENTITY_CODING) {
    return undefined;
  }
  return source.get(CONTENT_LENGTH) ?? undefined;
}

/** The one sanitized body both the proxy and the SSR path answer with. */
export function apiUnavailable(status: number): Response {
  return new Response(JSON.stringify({ error: "service unavailable" }), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

interface UpstreamRequest {
  readonly url: string;
  readonly init: RequestInit;
}

function buildUpstreamRequest(
  request: Request,
  deps: ApiTransportDeps,
  signal: AbortSignal,
): UpstreamRequest {
  const incoming = new URL(request.url);
  // Path and query ride verbatim: they are already encoded, and re-encoding
  // would change what the API matches on.
  const target = `${deps.origin}${incoming.pathname}${incoming.search}`;
  const init: RequestInit = {
    method: request.method,
    headers: forwardedRequestHeaders(request.headers),
    // Manual: an OAuth 302 belongs to the browser, and following it here would
    // both hide the redirect and re-issue the request against another origin.
    redirect: "manual",
    signal,
  };
  if (!BODILESS_METHODS.has(request.method.toUpperCase())) {
    // The stream, not a re-encode: the webhook route verifies its HMAC over
    // the exact bytes GitHub signed.
    const streaming: RequestInit & { duplex: "half" } = {
      ...init,
      body: request.body,
      duplex: "half",
    };
    return { url: target, init: streaming };
  }
  return { url: target, init };
}

/**
 * One request to the API. A connection failure and a timeout are the web
 * tier's own answers, sanitized to the same body the API's own error posture
 * would use; the caller's disconnect is answered without touching the API
 * again. Nothing is ever retried, because a retried mutation is a second
 * mutation. The budget runs until the API's headers arrive; the body then
 * streams at the caller's pace, so a large diff is not cut mid-transfer.
 */
export async function requestApi(
  request: Request,
  deps: ApiTransportDeps,
): Promise<Response> {
  const budgetMs = resolveUpstreamBudget(request, deps);
  const timeout = new AbortController();
  const timer = setTimeout(() => {
    timeout.abort();
  }, budgetMs);
  const signal = AbortSignal.any([request.signal, timeout.signal]);
  const upstream = buildUpstreamRequest(request, deps, signal);

  let response: Response;
  try {
    response = await deps.fetch(upstream.url, upstream.init);
  } catch (error) {
    if (request.signal.aborted) {
      // The caller went away; answering at all is a formality.
      return apiUnavailable(499);
    }
    const timedOut = timeout.signal.aborted;
    // The reason can quote the internal origin, so it rides as a FIELD: the
    // logging boundary redacts URL-shaped substrings, `msg` bypasses it.
    logUpstreamFailure(deps, request, error, timedOut);
    return apiUnavailable(timedOut ? 504 : 503);
  } finally {
    clearTimeout(timer);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: forwardedResponseHeaders(response.headers),
  });
}

function logUpstreamFailure(
  deps: ApiTransportDeps,
  request: Request,
  error: unknown,
  timedOut: boolean,
): void {
  const { logger } = deps;
  logger.error(timedOut ? "api request timed out" : "api request failed", {
    err: error,
    reqId: request.headers.get(REQUEST_ID_HEADER) ?? undefined,
  });
}
