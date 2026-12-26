import { constants } from "node:http2";
import { Providers, type Provider } from "types/generator-config";
import type { WireRoute } from "./body";
import { AnthropicSchemas, OpenAiSchemas, OpenRouterSchemas } from "./schemas";
import {
  CombinedDispatches,
  CombinedFailureReasons,
  type CombinedAttempt,
  type CombinedAttemptResult,
} from "./types";
import { failAttempt } from "./utils";

const MAX_RESPONSE_BYTES = 1_048_576;
const REJECTIONS = new Set<number>([
  constants.HTTP_STATUS_BAD_REQUEST,
  constants.HTTP_STATUS_UNAUTHORIZED,
  constants.HTTP_STATUS_FORBIDDEN,
  constants.HTTP_STATUS_NOT_FOUND,
  constants.HTTP_STATUS_UNPROCESSABLE_ENTITY,
  constants.HTTP_STATUS_TOO_MANY_REQUESTS,
]);

interface SentAttempt extends Pick<
  CombinedAttempt,
  "inputTokens" | "maxOutputTokens"
> {
  readonly route: WireRoute;
}

export async function readAnswer(
  response: Response,
  signal: AbortSignal,
  request: SentAttempt,
): Promise<CombinedAttemptResult> {
  const refused =
    response.status !== constants.HTTP_STATUS_OK || response.redirected;
  if (refused || signal.aborted) {
    void response.body?.cancel().catch(() => undefined);
    const dispatch = REJECTIONS.has(response.status)
      ? CombinedDispatches.TERMINAL
      : CombinedDispatches.UNCERTAIN;
    return failAttempt(CombinedFailureReasons.HTTP, dispatch);
  }
  if (!response.body) {
    return failAttempt(
      CombinedFailureReasons.INVALID_RESPONSE,
      CombinedDispatches.UNCERTAIN,
    );
  }

  const reader = response.body.getReader();
  function cancel() {
    void reader.cancel().catch(() => undefined);
  }
  signal.addEventListener("abort", cancel, { once: true });
  const buffer = new Uint8Array(MAX_RESPONSE_BYTES);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      const next = length + value.byteLength;
      if (next > MAX_RESPONSE_BYTES) {
        cancel();
        return failAttempt(
          CombinedFailureReasons.RESPONSE_TOO_LARGE,
          CombinedDispatches.UNCERTAIN,
        );
      }
      buffer.set(value, length);
      length = next;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  signal.throwIfAborted();
  const bytes = buffer.subarray(0, length);
  let envelope: unknown;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    envelope = JSON.parse(decoder.decode(bytes));
  } catch {
    return failAttempt(
      CombinedFailureReasons.INVALID_RESPONSE,
      CombinedDispatches.UNCERTAIN,
    );
  }
  return parseAnswer(envelope, request);
}

function getResponseSchemas(provider: Provider) {
  switch (provider) {
    case Providers.ANTHROPIC:
      return AnthropicSchemas;
    case Providers.OPENROUTER:
      return OpenRouterSchemas;
    case Providers.OPENAI:
      return OpenAiSchemas;
    default:
      throw new TypeError("Combined route has no HTTP response");
  }
}

/** Only OpenAI repeats the effort it used, and a request without one has none to check. */
function echoesEffort(answer: object, { effort }: WireRoute): boolean {
  if (effort === undefined || !("effort" in answer)) {
    return true;
  }
  return answer.effort === effort;
}

function parseAnswer(
  envelope: unknown,
  request: SentAttempt,
): CombinedAttemptResult {
  const { route } = request;
  const schemas = getResponseSchemas(route.provider);
  const terminal = schemas.terminal.safeParse(envelope).success;
  const dispatch = terminal
    ? CombinedDispatches.TERMINAL
    : CombinedDispatches.UNCERTAIN;
  const parsed = schemas.envelope.safeParse(envelope);
  if (!parsed.success) {
    return failAttempt(CombinedFailureReasons.INVALID_RESPONSE, dispatch);
  }
  const usage = parsed.data.usage ?? undefined;
  const exceeded =
    usage &&
    (usage.inputTokens > request.inputTokens ||
      usage.outputTokens > request.maxOutputTokens);
  if (exceeded) {
    return failAttempt(CombinedFailureReasons.LIMIT_EXCEEDED, dispatch, usage);
  }

  const result = schemas.answer.safeParse(envelope);
  const matches =
    result.success &&
    result.data.model === route.model &&
    echoesEffort(result.data, route);
  if (!matches) {
    return failAttempt(
      CombinedFailureReasons.INVALID_RESPONSE,
      dispatch,
      usage,
    );
  }
  const text = result.data.text;
  const value = usage ? { text, usage } : { text };
  return { ok: true, value };
}
