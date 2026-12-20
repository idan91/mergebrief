import { constants } from "node:http2";
import { NO_REDIRECT_FETCH_OPTIONS } from "../adapters/utils";
import { Providers, type Provider } from "types/generator-config";
import { buildCombinedHeaders, hasCombinedConnection } from "./utils";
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

const MAX_COUNT_BYTES = 4096;
const MAX_COUNT_MS = 15_000;

async function readCount(
  response: Response,
  signal: AbortSignal,
  provider: Provider,
) {
  const valid =
    response.status === constants.HTTP_STATUS_OK && !response.redirected;
  if (!valid || !response.body) {
    await response.body?.cancel();
    return undefined;
  }
  const bytes = new Uint8Array(MAX_COUNT_BYTES);
  let length = 0;
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    if (chunk.byteLength > MAX_COUNT_BYTES - length) {
      return undefined;
    }
    bytes.set(chunk, length);
    length += chunk.byteLength;
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const body = decoder.decode(bytes.subarray(0, length));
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
  const response = await transport.fetch(url, {
    method: "POST",
    ...NO_REDIRECT_FETCH_OPTIONS,
    headers: buildCombinedHeaders(provider, transport.connection.apiKey),
    body: renderCombinedCount(request.packet, request.route),
    signal,
  });
  const count = await readCount(response, signal, provider);
  const fits = count !== undefined && count <= request.inputTokens;
  return fits && !signal.aborted;
}
