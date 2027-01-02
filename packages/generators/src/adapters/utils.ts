import { AsyncLocalStorage } from "node:async_hooks";
import { constants } from "node:http2";
import { GeneratorError, GeneratorErrorKinds } from "../contract/errors";
import type { GenerateRequest } from "../contract/generator";
import { redactSecrets } from "../harness/redact";
import { enumPreservingJsonSchema } from "../validation/jsonSchema";
import type { z } from "zod/v4";

// 800 not 300: Azure's strict-schema 400 names the broken property past 300.
const PROVIDER_MESSAGE_MAX_CHARS = 800;

/** Every SDK client's log level, whatever its env asks: at `debug` an SDK prints request bodies to the console. */
export const SDK_LOG_LEVEL = "warn";

/** What a refused key's message tells the operator when the key came from the env by name. */
export const CHECK_KEY_VARIABLE_ADVICE =
  "check the configured apiKeyEnv variable's value";

/** How a 429 names a spent limit rather than a rate: OpenAI's code, then Anthropic's. */
export const QUOTA_SPENT_ERROR_CODE = "insufficient_quota";
export const SPEND_CAP_ERROR_CODE = "enforced_spend_limit_reached";

type TransportObserver = NonNullable<
  GenerateRequest<z.ZodType>["observeTransport"]
>;
const transportObservers = new AsyncLocalStorage<TransportObserver>();

function reportTransport(stage: Parameters<TransportObserver>[0]) {
  try {
    transportObservers.getStore()?.(stage);
  } catch {
    // Delivery and retry policy must survive a failed observer.
  }
}

/** Sends one provider request, through the caller's `runRequest` when it gave one. */
export function sendRequest<Output>(
  {
    runRequest,
    observeTransport,
  }: Pick<GenerateRequest<z.ZodType>, "runRequest" | "observeTransport">,
  send: () => Promise<Output>,
): Promise<Output> {
  const execute = () => (runRequest ? runRequest(send) : send());
  return observeTransport
    ? transportObservers.run(observeTransport, execute)
    : execute();
}

export function redactProviderMessage(message: string): string {
  return redactSecrets(message).slice(0, PROVIDER_MESSAGE_MAX_CHARS);
}

/** An SDK error's class, redacted message and status, which the worker reads to tell a rate limit from a timeout. */
export function sanitizeProviderCause(error: unknown, status?: number): Error {
  const name =
    error instanceof Error ? error.constructor.name : "TransportError";
  const message =
    error instanceof Error ? redactProviderMessage(error.message) : "";
  if (status === undefined) {
    return new Error(`${name}: ${message}`);
  }

  const cause = new Error(`${name} (status ${status}): ${message}`);
  return Object.assign(cause, { status });
}

/** An unrepresentable schema is a config error, never a failed generation. */
export function buildWireSchema<S extends z.ZodType>({
  schema,
  label,
}: Pick<GenerateRequest<S>, "schema" | "label">): Record<string, unknown> {
  try {
    return enumPreservingJsonSchema(schema);
  } catch (error) {
    throw new GeneratorError(
      GeneratorErrorKinds.CONFIG,
      `schema for ${label} is not representable as a strict JSON schema: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      { cause: error },
    );
  }
}

/** The user text for an adapter without content blocks: the shared prefix, a blank line, then the request's own text. */
export function joinUserText<S extends z.ZodType>(
  req: Pick<GenerateRequest<S>, "user" | "userPrefix">,
): string {
  if (req.userPrefix === undefined) {
    return req.user;
  }
  return `${req.userPrefix}\n\n${req.user}`;
}

/** Every current Claude model writes up to 128K output tokens; Haiku 4.5 and the 4.5 generation stop at 64K. */
const WIDE_OUTPUT_CLAUDE_MODEL =
  /claude-(?:fable|mythos|opus|sonnet|haiku)-(?:[5-9]|4-[6-9])(?!\d)/;
const WIDE_OUTPUT_MAX_TOKENS = 128_000;
/** The cap the anthropic adapter sends a request with none, and the ceiling of a model this table does not know. */
export const CLAUDE_OUTPUT_MAX_TOKENS = 64_000;

/**
 * The most output tokens a request to a Claude model id may ask for. An id
 * the table does not know gets 64K, which every Claude model still served
 * accepts; a provider prefix (`anthropic.`, `us.anthropic.`) is tolerated.
 */
export function readClaudeOutputCeiling(model: string): number {
  return WIDE_OUTPUT_CLAUDE_MODEL.test(model)
    ? WIDE_OUTPUT_MAX_TOKENS
    : CLAUDE_OUTPUT_MAX_TOKENS;
}

// fetch replays the body, the pull request's code, to a redirect's host and
// keeps `x-api-key` on a cross-origin hop.
export const NO_REDIRECT_FETCH_OPTIONS = { redirect: "error" } as const;

/** undici's words for a 3xx a `redirect: "error"` fetch refused. */
const REFUSED_REDIRECT = "unexpected redirect";
/** An SDK connection error wraps fetch's `TypeError`, which wraps undici's. */
const CAUSE_CHAIN_MAX_DEPTH = 4;

export const REFUSED_REDIRECT_MESSAGE =
  "the provider answered with a redirect, which is never followed: set baseUrl to the address it redirects to";

/**
 * Whether `error`, or a cause under it, is a redirect the client refused. No
 * retry clears one. An error with a status is the provider's own answer,
 * whose body may only quote those words.
 */
export function isRefusedRedirect(error: unknown): boolean {
  const answered =
    typeof error === "object" &&
    error !== null &&
    typeof Reflect.get(error, "status") === "number";
  if (answered) {
    return false;
  }

  let current = error;
  for (let depth = 0; depth < CAUSE_CHAIN_MAX_DEPTH; depth += 1) {
    if (!(current instanceof Error)) {
      return false;
    }
    if (current.message.includes(REFUSED_REDIRECT)) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

const MS_PER_SECOND = 1000;
/** The longest wait an SDK may sleep on a rate limit's word. */
const RETRY_AFTER_MAX_MS = 60_000;

/** The wait a refusal asks for, read as both SDKs read it: milliseconds, then seconds or a date. */
function readRetryAfterMs(headers: Headers): number {
  const askedMs = Number.parseFloat(headers.get("retry-after-ms") ?? "");
  if (askedMs > 0) {
    return askedMs;
  }
  const asked = headers.get("retry-after") ?? "";
  const askedSeconds = Number.parseFloat(asked);
  return Number.isNaN(askedSeconds)
    ? Date.parse(asked) - Date.now()
    : askedSeconds * MS_PER_SECOND;
}

/**
 * Both SDKs sleep for whatever `retry-after` asks, an hour included, and an
 * abort does not wake them. A 429 asking for more than `RETRY_AFTER_MAX_MS`
 * is marked not to be retried, so the SDK throws it at once and the caller
 * decides how long to wait. Any other status stays the SDK's to retry, since
 * no caller waits one out.
 */
export function refuseLongRetryAfter(
  fetch: typeof globalThis.fetch = globalThis.fetch,
): typeof globalThis.fetch {
  return async (input, init) => {
    reportTransport("transport-send");
    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (error) {
      reportTransport("transport-error");
      throw error;
    }
    reportTransport(response.ok ? "transport-response" : "transport-error");
    const { status, statusText, headers } = response;
    const isLongWait =
      status === constants.HTTP_STATUS_TOO_MANY_REQUESTS &&
      readRetryAfterMs(headers) > RETRY_AFTER_MAX_MS;
    if (!isLongWait) {
      return response;
    }
    const marked = new Headers(headers);
    marked.set("x-should-retry", "false");
    return new Response(response.body, { status, statusText, headers: marked });
  };
}
