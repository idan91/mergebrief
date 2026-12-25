import { Providers, type Provider } from "types/generator-config";
import { matchesExplanationOrigin } from "./body";
import { ConnectionSchema } from "./schemas";
import type {
  ExplanationAttemptResult,
  ExplanationDispatch,
  ExplanationFailureReason,
  ExplanationUsage,
  ExplanationTransport,
} from "./types";

export function failAttempt(
  reason: ExplanationFailureReason,
  dispatch: ExplanationDispatch,
  usage?: ExplanationUsage,
): ExplanationAttemptResult {
  const error = usage ? { reason, dispatch, usage } : { reason, dispatch };
  return { ok: false, error };
}

export function hasExplanationConnection(
  provider: Provider,
  connection: ExplanationTransport["connection"],
): boolean {
  const valid =
    ConnectionSchema.safeParse(connection).success &&
    matchesExplanationOrigin(provider, connection.host);
  return valid;
}

const MAX_SHORT_REPLY_BYTES = 4096;

/** A reply that holds no answer: a count or a refusal. Nothing when it is longer than one. */
export async function readShortText(
  response: Response,
  signal: AbortSignal,
): Promise<string | undefined> {
  if (!response.body) {
    return undefined;
  }
  const bytes = new Uint8Array(MAX_SHORT_REPLY_BYTES);
  let length = 0;
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    if (chunk.byteLength > MAX_SHORT_REPLY_BYTES - length) {
      return undefined;
    }
    bytes.set(chunk, length);
    length += chunk.byteLength;
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  return decoder.decode(bytes.subarray(0, length));
}

export function buildExplanationHeaders(
  provider: Provider,
  apiKey: string,
): Record<string, string> {
  const headers = { "Content-Type": "application/json" };
  if (provider === Providers.ANTHROPIC) {
    return {
      ...headers,
      "anthropic-version": "2023-06-01",
      "x-api-key": apiKey,
    };
  }
  return { ...headers, Authorization: `Bearer ${apiKey}` };
}
