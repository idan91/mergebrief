import { Providers } from "types/generator-config";
import { NO_REDIRECT_FETCH_OPTIONS } from "../adapters/utils";
import {
  findCombinedEndpoint,
  OPENAI_COMBINED_ROUTE,
  renderCombinedBody,
} from "./body";
import { sendWithEffort } from "./effort";
import { readAnswer } from "./response";
import { AttemptSchema } from "./schemas";
import {
  type CombinedFailureReason,
  CombinedDispatches,
  CombinedFailureReasons,
  type CombinedAttempt,
  type CombinedTransport,
  type CombinedAttemptResult,
} from "./types";
import {
  buildCombinedHeaders,
  failAttempt,
  hasCombinedConnection,
} from "./utils";

export { checkCombinedInput } from "./input";
export {
  CombinedDispatches,
  CombinedFailureReasons,
  type CombinedUsage,
} from "./types";

export async function sendCombinedAttempt(
  request: CombinedAttempt,
  transport: CombinedTransport,
): Promise<CombinedAttemptResult> {
  if (!AttemptSchema.safeParse(request).success) {
    return failAttempt(
      CombinedFailureReasons.INVALID_REQUEST,
      CombinedDispatches.NOT_SENT,
    );
  }
  const { provider } = request.route ?? OPENAI_COMBINED_ROUTE.transport;
  const endpoint = findCombinedEndpoint(provider);
  const available =
    endpoint &&
    hasCombinedConnection(provider, transport.connection) &&
    typeof transport.fetch === "function" &&
    typeof transport.isOutputSafe === "function";
  if (!available) {
    return failAttempt(
      CombinedFailureReasons.UNAVAILABLE,
      CombinedDispatches.NOT_SENT,
    );
  }

  if (request.signal?.aborted) {
    return failAttempt(
      CombinedFailureReasons.CANCELLED,
      CombinedDispatches.NOT_SENT,
    );
  }

  const controller = new AbortController();
  const stopped = Promise.withResolvers<CombinedAttemptResult>();
  function stop(reason: CombinedFailureReason) {
    stopped.resolve(failAttempt(reason, CombinedDispatches.UNCERTAIN));
    controller.abort();
  }
  const cancel = () => stop(CombinedFailureReasons.CANCELLED);
  const timer = setTimeout(
    () => stop(CombinedFailureReasons.TIMEOUT),
    request.timeoutMs,
  );
  request.signal?.addEventListener("abort", cancel, { once: true });
  try {
    const pending = dispatchAttempt(
      request,
      transport,
      controller.signal,
      endpoint.url,
    );
    return await Promise.race([pending, stopped.promise]);
  } catch {
    return failAttempt(
      CombinedFailureReasons.TRANSPORT,
      CombinedDispatches.UNCERTAIN,
    );
  } finally {
    clearTimeout(timer);
    request.signal?.removeEventListener("abort", cancel);
  }
}

async function dispatchAttempt(
  request: CombinedAttempt,
  transport: CombinedTransport,
  signal: AbortSignal,
  url: string,
): Promise<CombinedAttemptResult> {
  const route = request.route ?? OPENAI_COMBINED_ROUTE.transport;
  const body = renderCombinedBody(
    request.packet,
    request.maxOutputTokens,
    route,
  );
  const exceedsLocalBound =
    route.provider === Providers.OPENROUTER &&
    Buffer.byteLength(body) > request.inputTokens;
  if (exceedsLocalBound) {
    return failAttempt(
      CombinedFailureReasons.LIMIT_EXCEEDED,
      CombinedDispatches.NOT_SENT,
    );
  }
  const headers = buildCombinedHeaders(
    route.provider,
    transport.connection.apiKey,
  );
  const { packet, inputTokens, maxOutputTokens } = request;
  const sent = await sendWithEffort(route, signal, (wire) =>
    transport.fetch(url, {
      method: "POST",
      ...NO_REDIRECT_FETCH_OPTIONS,
      headers,
      body: renderCombinedBody(packet, maxOutputTokens, wire),
      signal,
    }),
  );
  const result = await readAnswer(sent.response, signal, {
    inputTokens,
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
    CombinedFailureReasons.OUTPUT_SECRET,
    CombinedDispatches.TERMINAL,
    usage,
  );
}
