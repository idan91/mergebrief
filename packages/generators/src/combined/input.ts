import { constants } from "node:http2";
import { NO_REDIRECT_FETCH_OPTIONS } from "../adapters/utils";
import { DEFAULT_OPENAI_BASE_URL } from "../config/consts";
import { renderCombinedCount } from "./body";
import { AttemptSchema, ConnectionSchema, InputCountSchema } from "./schemas";
import type { CombinedAttempt, CombinedTransport } from "./types";

const MAX_COUNT_BYTES = 4096;
const MAX_COUNT_MS = 15_000;

async function readCount(response: Response, signal: AbortSignal) {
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
  const parsed = InputCountSchema.safeParse(JSON.parse(body));
  return parsed.data?.input_tokens;
}

/** Count only after explicit confirmation. No packet leaves the instance for a quote. */
export async function checkCombinedInput(
  request: CombinedAttempt,
  transport: Pick<CombinedTransport, "connection" | "fetch">,
): Promise<boolean> {
  const valid =
    AttemptSchema.safeParse(request).success &&
    ConnectionSchema.safeParse(transport.connection).success;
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
  const response = await transport.fetch(
    `${DEFAULT_OPENAI_BASE_URL}/responses/input_tokens`,
    {
      method: "POST",
      ...NO_REDIRECT_FETCH_OPTIONS,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${transport.connection.apiKey}`,
      },
      body: renderCombinedCount(request.packet),
      signal,
    },
  );
  const count = await readCount(response, signal);
  const fits = count !== undefined && count <= request.inputTokens;
  return fits && !signal.aborted;
}
