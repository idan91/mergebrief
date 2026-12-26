import { NO_REDIRECT_FETCH_OPTIONS } from "../adapters/utils";
import { DEFAULT_OPENAI_BASE_URL } from "../config/consts";
import { renderCombinedBody } from "./body";
import { readAnswer } from "./response";
import { AttemptSchema, ConnectionSchema } from "./schemas";
import {
  type CombinedFailureReason,
  CombinedDispatches,
  CombinedFailureReasons,
  type CombinedAttempt,
  type CombinedTransport,
  type CombinedAttemptResult,
} from "./types";
import { failAttempt } from "./utils";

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
  const available =
    ConnectionSchema.safeParse(transport.connection).success &&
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
    const pending = dispatchAttempt(request, transport, controller.signal);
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
): Promise<CombinedAttemptResult> {
  const response = await transport.fetch(
    `${DEFAULT_OPENAI_BASE_URL}/responses`,
    {
      method: "POST",
      ...NO_REDIRECT_FETCH_OPTIONS,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${transport.connection.apiKey}`,
      },
      body: renderCombinedBody(request.packet, request.maxOutputTokens),
      signal,
    },
  );
  const result = await readAnswer(response, signal, request);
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
