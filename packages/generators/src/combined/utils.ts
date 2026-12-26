import { Providers, type Provider } from "types/generator-config";
import { matchesCombinedOrigin } from "./body";
import { ConnectionSchema } from "./schemas";
import type {
  CombinedAttemptResult,
  CombinedDispatch,
  CombinedFailureReason,
  CombinedUsage,
  CombinedTransport,
} from "./types";

export function failAttempt(
  reason: CombinedFailureReason,
  dispatch: CombinedDispatch,
  usage?: CombinedUsage,
): CombinedAttemptResult {
  const error = usage ? { reason, dispatch, usage } : { reason, dispatch };
  return { ok: false, error };
}

export function hasCombinedConnection(
  provider: Provider,
  connection: CombinedTransport["connection"],
): boolean {
  const valid =
    ConnectionSchema.safeParse(connection).success &&
    matchesCombinedOrigin(provider, connection.host);
  return valid;
}

export function buildCombinedHeaders(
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
