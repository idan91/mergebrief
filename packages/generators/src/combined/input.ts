import { constants } from "node:http2";
import { NO_REDIRECT_FETCH_OPTIONS } from "../adapters/utils";
import { Providers, type Provider } from "types/generator-config";
import { sendWithEffort } from "./effort";
import {
  buildCombinedHeaders,
  hasCombinedConnection,
  readShortText,
} from "./utils";
import {
  findCombinedEndpoint,
  OPENAI_COMBINED_ROUTE,
  renderCombinedBody,
  renderCombinedCount,
} from "./body";
import {
  AttemptSchema,
  AnthropicCountSchema,
  InputCountSchema,
} from "./schemas";
import type { CombinedAttempt, CombinedTransport } from "./types";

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
export async function checkCombinedInput(
  request: CombinedAttempt,
  transport: Pick<CombinedTransport, "connection" | "fetch">,
): Promise<boolean> {
  const { provider } = request.route ?? OPENAI_COMBINED_ROUTE.transport;
  const valid =
    AttemptSchema.safeParse(request).success &&
    hasCombinedConnection(provider, transport.connection);
  if (!valid || request.signal?.aborted) {
    return false;
  }
  const controller = new AbortController();
  const stopped = Promise.withResolvers<boolean>();
  function stop() {
    stopped.resolve(false);
    controller.abort();
  }
  const timer = setTimeout(stop, Math.min(request.timeoutMs, MAX_COUNT_MS));
  request.signal?.addEventListener("abort", stop, { once: true });
  try {
    const pending = measureInput(request, transport, controller.signal);
    return await Promise.race([pending, stopped.promise]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    request.signal?.removeEventListener("abort", stop);
  }
}

/** Without a route the count names no effort, so there is none to refuse. */
async function sendCount(
  packet: string,
  route: CombinedAttempt["route"],
  signal: AbortSignal,
  send: (body: string) => Promise<Response>,
): Promise<Response> {
  if (!route) {
    return send(renderCombinedCount(packet));
  }
  const { response } = await sendWithEffort(route, signal, (wire) =>
    send(renderCombinedCount(packet, wire)),
  );
  return response;
}

async function measureInput(
  request: CombinedAttempt,
  transport: Pick<CombinedTransport, "connection" | "fetch">,
  signal: AbortSignal,
) {
  const { provider } = request.route ?? OPENAI_COMBINED_ROUTE.transport;
  if (provider === Providers.OPENROUTER) {
    const body = renderCombinedBody(
      request.packet,
      request.maxOutputTokens,
      request.route,
    );
    return Buffer.byteLength(body) <= request.inputTokens;
  }
  const url = findCombinedEndpoint(provider)?.countUrl;
  if (!url) {
    return false;
  }
  const headers = buildCombinedHeaders(provider, transport.connection.apiKey);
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
  const fits = count !== undefined && count <= request.inputTokens;
  return fits && !signal.aborted;
}
