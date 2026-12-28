import { constants } from "node:http2";
import { NO_REDIRECT_FETCH_OPTIONS } from "../adapters/utils";
import { Providers, type Provider } from "types/generator-config";
import { sendWithEffort } from "./effort";
import {
  buildExplanationHeaders,
  hasExplanationConnection,
  readShortText,
} from "./utils";
import {
  estimateExplanationTokens,
  findExplanationEndpoint,
  OPENAI_EXPLANATION_ROUTE,
  renderExplanationBody,
  renderExplanationCount,
} from "./body";
import {
  AttemptSchema,
  AnthropicCountSchema,
  InputCountSchema,
} from "./schemas";
import {
  ExplanationInputChecks,
  type ExplanationAttempt,
  type ExplanationInputCheck,
  type ExplanationTransport,
} from "./types";

const MAX_COUNT_MS = 15_000;

async function readCount(
  response: Response,
  signal: AbortSignal,
  provider: Provider,
) {
  const valid =
    response.status === constants.HTTP_STATUS_OK && !response.redirected;
  if (!valid) {
    await response.body?.cancel();
    return undefined;
  }
  const body = await readShortText(response, signal);
  if (body === undefined) {
    return undefined;
  }
  const schema =
    provider === Providers.ANTHROPIC ? AnthropicCountSchema : InputCountSchema;
  const parsed = schema.safeParse(JSON.parse(body));
  return parsed.data?.input_tokens;
}

/** Count only after explicit confirmation. No packet leaves the instance for a quote. */
export async function checkExplanationInput(
  request: ExplanationAttempt,
  transport: Pick<ExplanationTransport, "connection" | "fetch">,
  authorize?: () => Promise<boolean>,
): Promise<ExplanationInputCheck> {
  const { provider } = request.route ?? OPENAI_EXPLANATION_ROUTE.transport;
  const valid =
    AttemptSchema.safeParse(request).success &&
    hasExplanationConnection(provider, transport.connection);
  if (!valid || request.signal?.aborted) {
    return ExplanationInputChecks.UNCOUNTED;
  }
  const controller = new AbortController();
  const stopped = Promise.withResolvers<ExplanationInputCheck>();
  function stop() {
    stopped.resolve(ExplanationInputChecks.UNCOUNTED);
    controller.abort();
  }
  // Only provider time counts here. The worker bounds authorization and all
  // packets together through the request signal.
  let remaining = Math.min(request.timeoutMs, MAX_COUNT_MS);
  let started = performance.now();
  let timer = setTimeout(stop, remaining);
  const fetch: typeof transport.fetch = async (address, init) => {
    if (authorize) {
      clearTimeout(timer);
      remaining -= performance.now() - started;
      controller.signal.throwIfAborted();
      const allowed = remaining > 0 && (await authorize());
      if (!allowed) {
        stop();
      }
      controller.signal.throwIfAborted();
      started = performance.now();
      timer = setTimeout(stop, remaining);
    }
    return transport.fetch(address, init);
  };
  request.signal?.addEventListener("abort", stop, { once: true });
  try {
    const pending = measureInput(
      request,
      { ...transport, fetch },
      controller.signal,
    );
    return await Promise.race([pending, stopped.promise]);
  } catch {
    return ExplanationInputChecks.UNCOUNTED;
  } finally {
    clearTimeout(timer);
    request.signal?.removeEventListener("abort", stop);
  }
}

function compareWithLimit(
  tokens: number,
  { maxInputTokens }: ExplanationAttempt,
): ExplanationInputCheck {
  return tokens <= maxInputTokens
    ? ExplanationInputChecks.FITS
    : ExplanationInputChecks.TOO_LARGE;
}

/** Without a route the count names no effort, so there is none to refuse. */
async function sendCount(
  packet: string,
  route: ExplanationAttempt["route"],
  signal: AbortSignal,
  send: (body: string) => Promise<Response>,
): Promise<Response> {
  if (!route) {
    return send(renderExplanationCount(packet));
  }
  const { response } = await sendWithEffort(route, signal, (wire) =>
    send(renderExplanationCount(packet, wire)),
  );
  return response;
}

async function measureInput(
  request: ExplanationAttempt,
  transport: Pick<ExplanationTransport, "connection" | "fetch">,
  signal: AbortSignal,
): Promise<ExplanationInputCheck> {
  const { provider } = request.route ?? OPENAI_EXPLANATION_ROUTE.transport;
  if (provider === Providers.OPENROUTER) {
    const body = renderExplanationBody(
      request.packet,
      request.maxOutputTokens,
      request.route,
    );
    const estimate = estimateExplanationTokens(body);
    return compareWithLimit(estimate, request);
  }
  const url = findExplanationEndpoint(provider)?.countUrl;
  if (!url) {
    return ExplanationInputChecks.UNCOUNTED;
  }
  const headers = buildExplanationHeaders(
    provider,
    transport.connection.apiKey,
  );
  const send = (body: string) =>
    transport.fetch(url, {
      method: "POST",
      ...NO_REDIRECT_FETCH_OPTIONS,
      headers,
      body,
      signal,
    });
  const { packet, route } = request;
  const response = await sendCount(packet, route, signal, send);
  const count = await readCount(response, signal, provider);
  const isUncounted = count === undefined || signal.aborted;
  return isUncounted
    ? ExplanationInputChecks.UNCOUNTED
    : compareWithLimit(count, request);
}
