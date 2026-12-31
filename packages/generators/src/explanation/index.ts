import { Providers } from "types/generator-config";
import { NO_REDIRECT_FETCH_OPTIONS } from "../adapters/utils";
import {
  estimateExplanationTokens,
  findExplanationEndpoint,
  OPENAI_EXPLANATION_ROUTE,
  renderExplanationBody,
} from "./body";
import { sendWithEffort } from "./effort";
import { findLastSendAt, startRequestTiming } from "./request-timing";
import { readAnswer } from "./response";
import { AttemptSchema } from "./schemas";
import {
  type ExplanationFailureReason,
  ExplanationDispatches,
  ExplanationFailureReasons,
  type ExplanationAttempt,
  type ExplanationTransport,
  type ExplanationAttemptResult,
} from "./types";
import {
  buildExplanationHeaders,
  failAttempt,
  hasExplanationConnection,
} from "./utils";

export { checkExplanationInput } from "./input";
export { isRateLimitResponse } from "./rate-limit";
export {
  ExplanationDispatches,
  ExplanationFailureReasons,
  ExplanationInputChecks,
  type ExplanationFailure,
  type ExplanationFailureReason,
  type ExplanationInputCheck,
  type ExplanationUsage,
} from "./types";

export async function sendExplanationAttempt(
  request: ExplanationAttempt,
  transport: ExplanationTransport,
): Promise<ExplanationAttemptResult> {
  if (!AttemptSchema.safeParse(request).success) {
    return failAttempt(
      ExplanationFailureReasons.INVALID_REQUEST,
      ExplanationDispatches.NOT_SENT,
    );
  }
  const { provider } = request.route ?? OPENAI_EXPLANATION_ROUTE.transport;
  const endpoint = findExplanationEndpoint(provider);
  const available =
    endpoint &&
    hasExplanationConnection(provider, transport.connection) &&
    typeof transport.fetch === "function" &&
    typeof transport.isOutputSafe === "function";
  if (!available) {
    return failAttempt(
      ExplanationFailureReasons.UNAVAILABLE,
      ExplanationDispatches.NOT_SENT,
    );
  }

  if (request.signal?.aborted) {
    return failAttempt(
      ExplanationFailureReasons.CANCELLED,
      ExplanationDispatches.NOT_SENT,
    );
  }

  if (findLastSendAt(request) < Date.now()) {
    return failAttempt(
      ExplanationFailureReasons.TIMEOUT,
      ExplanationDispatches.NOT_SENT,
    );
  }

  const controller = new AbortController();
  const stopped = Promise.withResolvers<ExplanationAttemptResult>();
  function stop(reason: ExplanationFailureReason) {
    stopped.resolve(failAttempt(reason, timing.readDispatch()));
    controller.abort();
  }
  const cancel = () => stop(ExplanationFailureReasons.CANCELLED);
  const timing = startRequestTiming(
    request,
    transport.fetch,
    controller.signal,
    stop,
  );
  request.signal?.addEventListener("abort", cancel, { once: true });
  try {
    const pending = dispatchAttempt(
      request,
      { ...transport, fetch: transport.gate?.(timing.fetch) ?? timing.fetch },
      controller.signal,
      endpoint.url,
    );
    const result = await Promise.race([pending, stopped.promise]);
    const dispatch = timing.readDispatch();
    const neverSent = !result.ok && dispatch === ExplanationDispatches.NOT_SENT;
    return neverSent ? failAttempt(result.error.reason, dispatch) : result;
  } catch {
    return failAttempt(
      ExplanationFailureReasons.TRANSPORT,
      timing.readDispatch(),
    );
  } finally {
    timing.end();
    request.signal?.removeEventListener("abort", cancel);
  }
}

async function dispatchAttempt(
  request: ExplanationAttempt,
  transport: ExplanationTransport,
  signal: AbortSignal,
  url: string,
): Promise<ExplanationAttemptResult> {
  const route = request.route ?? OPENAI_EXPLANATION_ROUTE.transport;
  const body = renderExplanationBody(
    request.packet,
    request.maxOutputTokens,
    route,
  );
  const exceedsLocalBound =
    route.provider === Providers.OPENROUTER &&
    estimateExplanationTokens(body) > request.maxInputTokens;
  if (exceedsLocalBound) {
    return failAttempt(
      ExplanationFailureReasons.LIMIT_EXCEEDED,
      ExplanationDispatches.NOT_SENT,
    );
  }
  const headers = buildExplanationHeaders(
    route.provider,
    transport.connection.apiKey,
  );
  const { packet, maxOutputTokens } = request;
  const sent = await sendWithEffort(route, signal, (wire) =>
    transport.fetch(url, {
      method: "POST",
      ...NO_REDIRECT_FETCH_OPTIONS,
      headers,
      body: renderExplanationBody(packet, maxOutputTokens, wire),
      signal,
    }),
  );
  const result = await readAnswer(sent.response, signal, {
    maxOutputTokens,
    route: sent.route,
  });
  if (!result.ok) {
    return result;
  }

  const { text, usage } = result.value;
  try {
    const safe =
      !text.includes(transport.connection.apiKey) &&
      Object.is(transport.isOutputSafe(text), true);
    if (safe) {
      return result;
    }
  } catch {
    // The guard itself may throw an error containing protected output.
  }
  return failAttempt(
    ExplanationFailureReasons.OUTPUT_SECRET,
    ExplanationDispatches.TERMINAL,
    usage,
  );
}
