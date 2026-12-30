import { DEFAULT_ANTHROPIC_MODEL } from "../config/generator-config";
import Anthropic, {
  AnthropicError,
  APIConnectionError,
  RetryableError,
  type ClientOptions,
} from "@anthropic-ai/sdk";
import type { Effort } from "types/generator-config";
import { z } from "zod/v4";
import {
  GeneratorError,
  GeneratorErrorKinds,
  type GeneratorErrorKind,
} from "../contract/errors";
import type { GenerateRequest, Generator, Logger } from "../contract/generator";
import {
  runWithSchemaFloor,
  schemaFeedbackMessage,
  type RunWithSchemaFloorArgs,
} from "../validation/enforceSchema";
import { enumPreservingJsonSchema } from "../validation/jsonSchema";
import type { Generation } from "../contract/generation";
import { DEFAULT_ANTHROPIC_BASE_URL } from "../config/consts";
import {
  rideOutOverload,
  type OverloadWaits,
  type ResendOptions,
} from "./provider-overload";
import {
  CLAUDE_OUTPUT_MAX_TOKENS,
  NO_REDIRECT_FETCH_OPTIONS,
  readClaudeOutputCeiling,
  redactProviderMessage,
  refuseLongRetryAfter,
  REFUSED_REDIRECT_MESSAGE,
  SPEND_CAP_ERROR_CODE,
  sanitizeProviderCause,
  SDK_LOG_LEVEL,
  sendRequest,
  isRefusedRedirect,
} from "./utils";

// Keep the real SDK assignable while tests fake this narrow slice with satisfies.

/** The response fields the adapter reads off a finished stream. */
export interface AnthropicStreamResponse {
  stop_reason: string | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
  content: { type: string }[];
}

/** The stream-handle surface the adapter drives. */
export interface AnthropicStreamHandle {
  on(
    event: "streamEvent",
    listener: (event: Anthropic.MessageStreamEvent) => void,
  ): unknown;
  finalMessage(): Promise<AnthropicStreamResponse>;
}

/** The client surface the adapter needs, `Anthropic` satisfies it as-is. */
export interface AnthropicStreamingClient {
  messages: {
    stream(
      body: Parameters<Anthropic["messages"]["stream"]>[0],
      options?: ResendOptions & { signal?: AbortSignal },
    ): AnthropicStreamHandle;
  };
}

/**
 * Cache the stable system prefix and stream to avoid the SDK's adaptive-thinking timeout guard.
 * Send schema without an SDK parse callback: eager parsing would bypass salvage/retry/dump.
 * Convert residual JSON parsing rejections into floor-visible attempts.
 * The shared schema floor owns validation regardless of native structured-output enforcement.
 */
const CUT_STOP_REASON: Anthropic.StopReason = "max_tokens";
const HTTP_BAD_REQUEST = 400;
const HTTP_TOO_MANY_REQUESTS = 429;
/** The documented openings of the 400 for a spend limit the operator set. */
const OWN_SPEND_LIMIT_MESSAGE_PREFIXES = [
  "You have reached your specified API usage limits",
  "You have reached your specified workspace API usage limits",
] as const;

/**
 * The body of a 429 for the tier's monthly spend cap. Its `error.type` is
 * `rate_limit_error`, as for a rate limit; only `details.error_code` differs.
 */
const SpendCapBodySchema = z.object({
  error: z.object({
    details: z.object({ error_code: z.literal(SPEND_CAP_ERROR_CODE) }),
  }),
});

/** The body of a 400; a spend limit the operator set says so only in `message`. */
const InvalidRequestBodySchema = z.object({
  error: z.object({
    type: z.literal("invalid_request_error"),
    message: z.string(),
  }),
});

/**
 * The shared prefix is its own block with a cache breakpoint, so the run's
 * requests read it from the cache; a request without one sends the plain
 * string, byte for byte as before.
 */
function buildUserContent<S extends z.ZodType>(
  req: GenerateRequest<S>,
): Anthropic.MessageParam["content"] {
  if (req.userPrefix === undefined) {
    return req.user;
  }
  return [
    {
      type: "text",
      text: req.userPrefix,
      cache_control: { type: "ephemeral" },
    },
    { type: "text", text: req.user },
  ];
}

export interface AnthropicClientOptions {
  apiKey: string;
  /** The Instance config's gateway host root, without `/v1`; the canonical host when absent. */
  baseUrl?: string | undefined;
  /** Injected for fetch-level test fixtures. */
  fetch?: typeof globalThis.fetch | undefined;
  /** Injected so tests skip the SDK's retry backoff; absent keeps its default. */
  maxRetries?: number | undefined;
}

/**
 * An explicit `baseURL` and a null `authToken` keep the SDK from reading
 * `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN`; `ANTHROPIC_CUSTOM_HEADERS`
 * still merges over the auth headers.
 */
export function createAnthropicClient(
  options: AnthropicClientOptions,
): Anthropic {
  const clientOptions: ClientOptions = {
    apiKey: options.apiKey,
    authToken: null,
    logLevel: SDK_LOG_LEVEL,
    baseURL: options.baseUrl ?? DEFAULT_ANTHROPIC_BASE_URL,
    fetchOptions: NO_REDIRECT_FETCH_OPTIONS,
    fetch: refuseLongRetryAfter(options.fetch),
  };

  if (options.maxRetries !== undefined) {
    clientOptions.maxRetries = options.maxRetries;
  }
  return new Anthropic(clientOptions);
}

export class AnthropicGenerator implements Generator {
  private readonly client: AnthropicStreamingClient;
  private readonly failureDir: string;
  private readonly model: string;
  private readonly overloadWaits: OverloadWaits | undefined;

  constructor(
    client: AnthropicStreamingClient,
    failureDir = "out",
    model: string = DEFAULT_ANTHROPIC_MODEL,
    overloadWaits?: OverloadWaits,
  ) {
    this.client = client;
    this.failureDir = failureDir;
    this.model = model;
    this.overloadWaits = overloadWaits;
  }

  origin(effort: Effort): Generation {
    return { provider: "anthropic", model: this.model, effort };
  }

  async generate<S extends z.ZodType>(
    req: GenerateRequest<S>,
  ): Promise<z.infer<S>> {
    const log = req.log ?? (() => {});
    const baseMessages: Anthropic.MessageParam[] = [
      { role: "user", content: buildUserContent(req) },
    ];

    // Built once per generate(): an unrepresentable schema is a programmer/
    // config error (taxonomy kind config), not a generation failure.
    let wireSchema: Record<string, unknown>;
    try {
      wireSchema = enumPreservingJsonSchema(req.schema);
    } catch (error) {
      throw new GeneratorError(
        GeneratorErrorKinds.CONFIG,
        `schema for ${req.label} is not representable as a strict JSON schema: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
        { cause: error },
      );
    }

    const floor: RunWithSchemaFloorArgs<S> = {
      schema: req.schema,
      label: req.label,
      failureDir: this.failureDir,
      log,
      attempt: async (feedback) => {
        // On retry, the model sees its own failed output plus the validation
        // errors, mid-conversation assistant turns are fine (only last-turn
        // prefill is disallowed), and the cached system+user prefix is reused.
        const messages: Anthropic.MessageParam[] = feedback
          ? [
              ...baseMessages,
              { role: "assistant", content: feedback.raw },
              { role: "user", content: schemaFeedbackMessage(feedback.error) },
            ]
          : baseMessages;

        const outcome = await sendRequest(req, () =>
          rideOutOverload(
            (resend) => this.request(req, wireSchema, messages, log, resend),
            { waits: this.overloadWaits, signal: req.signal, log },
          ).catch((error: unknown) => {
            // Recognized SDK failures adopt the shared taxonomy; anything
            // unrecognized, most importantly aborts, propagates UNTOUCHED.
            throw classifySdkError(error);
          }),
        );
        if ("sdkParseFailure" in outcome) {
          // The SDK's eager JSON.parse rejected (non-JSON output): hand the
          // delta-accumulated raw to the pipeline as a failed attempt so
          // salvage/retry/dump still run, unless the stream stopped at the cap.
          if (outcome.stopReason === CUT_STOP_REASON) {
            return { raw: outcome.raw, cut: true };
          }
          return { raw: outcome.raw, invalidReason: outcome.sdkParseFailure };
        }

        const response = outcome.response;
        if (response.stop_reason === CUT_STOP_REASON) {
          return { raw: textContent(response), cut: true };
        }
        if (response.stop_reason === "refusal") {
          throw new GeneratorError(
            GeneratorErrorKinds.REFUSAL,
            `Model refused to produce the ${req.label}.`,
          );
        }

        const raw = textContent(response);
        if (raw === "") {
          // Preserve the pre-pipeline diagnostic for a no-text response.
          return {
            raw,
            invalidReason: `No structured output for ${req.label} (stop_reason=${response.stop_reason}).`,
          };
        }
        // The pipeline owns validation (identical message shapes via
        // parseStructuredText), so only the raw text crosses the boundary.
        return { raw };
      },
    };

    if (req.salvageFields) {
      floor.salvageFields = req.salvageFields;
    }
    if (req.onWarning) {
      floor.onWarning = req.onWarning;
    }
    if (req.redact) {
      floor.redact = req.redact;
    }
    if (req.screenAttempt) {
      floor.screenAttempt = req.screenAttempt;
    }

    return runWithSchemaFloor(floor);
  }

  /** One streamed request with live progress + heartbeat logging. */
  private async request<S extends z.ZodType>(
    req: GenerateRequest<S>,
    wireSchema: Record<string, unknown>,
    messages: Anthropic.MessageParam[],
    log: Logger,
    resend: ResendOptions,
  ): Promise<
    | { response: AnthropicStreamResponse }
    | {
        sdkParseFailure: string;
        raw: string;
        stopReason: Anthropic.StopReason | undefined;
      }
  > {
    // The request options' `signal` aborts the HTTP stream itself, the SDK
    // rejects with APIUserAbortError and no further output tokens are billed.
    const requestedOutputTokens =
      req.maxOutputTokens ?? CLAUDE_OUTPUT_MAX_TOKENS;
    const ceiling = readClaudeOutputCeiling(this.model);
    const stream = this.client.messages.stream(
      {
        model: this.model,
        max_tokens: Math.min(requestedOutputTokens, ceiling),
        thinking: { type: "adaptive" },
        output_config: {
          // Schema only, never a client parse callback (see class docs).
          format: { type: "json_schema", schema: wireSchema },
          effort: req.effort,
        },
        system: [
          {
            type: "text",
            text: req.system,
            cache_control: { type: "ephemeral" },
          },
        ],
        messages,
      },
      req.signal ? { ...resend, signal: req.signal } : resend,
    );

    // Live progress: phase + elapsed + output size. A heartbeat covers the long
    // silent stretches (e.g. extended thinking) where no deltas arrive. The
    // accumulated text doubles as the raw output when the SDK's eager parse
    // rejects the final message before we can read it.
    const start = Date.now();
    const elapsed = (): string =>
      `${((Date.now() - start) / 1000).toFixed(0)}s`;
    let phase: "thinking" | "writing" = "thinking";
    let collected = "";
    let stopReason: Anthropic.StopReason | undefined;
    // Usage accumulated from stream events: the fallback source when the
    // SDK's eager parse rejects finalMessage(), the truncated attempt is
    // the EXPENSIVE one, and its spend must not vanish from onUsage sums.
    // Boxed because closure writes don't survive TS's flow narrowing.
    const streamUsage: {
      current: {
        input: number;
        output: number;
        cacheRead: number;
        cacheWrite: number;
      } | null;
    } = { current: null };
    stream.on("streamEvent", (event) => {
      if (event.type === "message_start") {
        req.onResponseStart?.();
        streamUsage.current = {
          input: event.message.usage.input_tokens,
          output: event.message.usage.output_tokens,
          cacheRead: event.message.usage.cache_read_input_tokens ?? 0,
          cacheWrite: event.message.usage.cache_creation_input_tokens ?? 0,
        };
      } else if (event.type === "message_delta") {
        stopReason = event.delta.stop_reason ?? undefined;
        // Cumulative per the API: overwrite, never add.
        if (streamUsage.current) {
          streamUsage.current.output = event.usage.output_tokens;
        }
      } else if (
        event.type === "content_block_start" &&
        event.content_block.type === "text"
      ) {
        phase = "writing";
        log(`writing ${req.label}… (${elapsed()})`);
      } else if (
        event.type === "content_block_delta" &&
        event.delta.type === "text_delta"
      ) {
        collected += event.delta.text;
      }
    });
    log(`thinking… (${req.label})`);
    const heartbeat = setInterval(() => {
      const size = collected.length > 0 ? `, ${collected.length} chars` : "";
      log(`…${phase} ${req.label} (${elapsed()}${size})`);
    }, 5000);

    let response: AnthropicStreamResponse;
    try {
      response = await stream.finalMessage();
    } catch (error) {
      if (
        error instanceof AnthropicError &&
        error.message.startsWith("Failed to parse structured output")
      ) {
        // The stream completed and was billed, the rejection is the SDK's
        // parse, not the request. Report what the events carried.
        if (streamUsage.current) {
          req.onUsage?.({
            inputTokens: streamUsage.current.input,
            outputTokens: streamUsage.current.output,
            cacheReadTokens: streamUsage.current.cacheRead,
            cacheWriteTokens: streamUsage.current.cacheWrite,
          });
        }
        return { sdkParseFailure: error.message, raw: collected, stopReason };
      }
      throw error;
    } finally {
      clearInterval(heartbeat);
    }

    const usage = response.usage;
    log(
      `done in ${elapsed()} — tokens in:${usage.input_tokens} out:${usage.output_tokens} ` +
        `cache_read:${usage.cache_read_input_tokens ?? 0}`,
    );
    req.onUsage?.({
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    });
    return { response };
  }
}

/**
 * Classify recognized SDK auth/config/transient failures after SDK retries.
 * Unknown failures, aborts and custom rejections must propagate unchanged.
 */
export function classifySdkError(error: unknown): unknown {
  if (isRefusedRedirect(error)) {
    return new GeneratorError(
      GeneratorErrorKinds.CONFIG,
      REFUSED_REDIRECT_MESSAGE,
      { cause: sanitizeProviderCause(error) },
    );
  }
  // Statusless-but-retryable SDK failures (connection errors, middleware
  // RetryableError surfacing after retry exhaustion) are provider-transient.
  if (error instanceof APIConnectionError || error instanceof RetryableError) {
    return new GeneratorError(
      GeneratorErrorKinds.PROVIDER_TRANSIENT,
      redactProviderMessage(error.message),
      { cause: sanitizeProviderCause(error) },
    );
  }
  if (typeof error !== "object" || error === null) {
    return error;
  }
  if (Reflect.get(error, "name") === "APIUserAbortError") {
    return error;
  }
  const status = Reflect.get(error, "status");
  if (typeof status !== "number") {
    return wrapStatuslessSdkError(error);
  }
  // The SDK builds its message from the response body, and the error keeps
  // that body and the response headers: neither rides on.
  const message =
    error instanceof Error
      ? redactProviderMessage(error.message)
      : `transport error (status ${status})`;
  const options = { cause: sanitizeProviderCause(error, status) };
  return new GeneratorError(classifySdkStatus(status, error), message, options);
}

function classifySdkStatus(status: number, error: object): GeneratorErrorKind {
  if (status === 401 || status === 403) {
    return GeneratorErrorKinds.AUTH;
  }
  if (isSpendLimitError(status, error)) {
    return GeneratorErrorKinds.PROVIDER_SPEND_LIMIT;
  }
  if (status === 400 || status === 404) {
    return GeneratorErrorKinds.CONFIG;
  }
  if (status === 408 || status === 429 || status >= 500) {
    return GeneratorErrorKinds.PROVIDER_TRANSIENT;
  }
  return GeneratorErrorKinds.OPAQUE;
}

/**
 * The tier's spend cap (a 429 naming it) or a limit the operator set (a 400
 * whose message opens as documented). The SDK error's `error` holds the body.
 */
function isSpendLimitError(status: number, error: object): boolean {
  const body = Reflect.get(error, "error");
  if (status === HTTP_TOO_MANY_REQUESTS) {
    return SpendCapBodySchema.safeParse(body).success;
  }
  if (status !== HTTP_BAD_REQUEST) {
    return false;
  }
  const invalidRequest = InvalidRequestBodySchema.safeParse(body);
  if (!invalidRequest.success) {
    return false;
  }
  const bodyMessage = invalidRequest.data.error.message;
  return OWN_SPEND_LIMIT_MESSAGE_PREFIXES.some((prefix) =>
    bodyMessage.startsWith(prefix),
  );
}

/**
 * Statusless SDK failures that aren't aborts (e.g. "stream ended without a
 * message") still belong to the taxonomy, opaque, under a sanitized cause.
 */
function wrapStatuslessSdkError(error: unknown): unknown {
  if (error instanceof AnthropicError) {
    return new GeneratorError(
      GeneratorErrorKinds.OPAQUE,
      redactProviderMessage(error.message),
      { cause: sanitizeProviderCause(error) },
    );
  }
  return error;
}

/** The response's text content, the raw (possibly invalid) structured output. */
function textContent(response: { content: { type: string }[] }): string {
  return response.content
    .filter(
      (block): block is { type: "text"; text: string } => block.type === "text",
    )
    .map((block) => block.text)
    .join("");
}
