import OpenAI, { type ClientOptions } from "openai";
import type { Result } from "types/utils";
import {
  configError,
  ConfigErrorReasons,
  type ConfigError,
} from "../contract/errors";
import type { Logger } from "../contract/generator";
import { OpenAiCompatibleCore, type OpenAiChatTransport } from "./openaiCore";
import { DEFAULT_OPENAI_BASE_URL } from "../config/consts";
import { rideOutOverload, type OverloadWaits } from "./provider-overload";
import {
  CHECK_KEY_VARIABLE_ADVICE,
  isRefusedRedirect,
  NO_REDIRECT_FETCH_OPTIONS,
  refuseLongRetryAfter,
  REFUSED_REDIRECT_MESSAGE,
  SDK_LOG_LEVEL,
} from "./utils";

/**
 * The model preflight checks credentials and model existence in one call.
 * Custom baseURL probes warn instead of refusing boot because compatible servers may lack /models.
 */

export interface OpenAiAssemblyOptions {
  apiKey: string;
  /** What a refused key's message tells the operator to do; the env key's advice when absent. */
  rejectedKeyAdvice?: string | undefined;
  model: string;
  failureDir: string;
  baseUrl?: string | undefined;
  /** Attribution headers (openrouter sets referer/title). */
  defaultHeaders?: Record<string, string> | undefined;
  /** Origin provider token, e.g. "openai". */
  provider: string;
  log?: Logger | undefined;
  /** Injected for fetch-level test fixtures. */
  fetch?: typeof globalThis.fetch | undefined;
  /** Injected so tests skip the SDK's retry backoff; absent keeps its default. */
  maxRetries?: number;
  /** How long a generation waits out an overloaded provider; absent never waits. The preflight never does. */
  overloadWaits?: OverloadWaits | undefined;
}

export interface OpenAiClientOptions {
  apiKey: string;
  /** The host root every request goes to; never read from the env. */
  baseUrl: string;
  defaultHeaders?: Record<string, string> | undefined;
  /** Injected for fetch-level test fixtures. */
  fetch?: typeof globalThis.fetch | undefined;
  /** Injected so tests skip the SDK's retry backoff; absent keeps its default. */
  maxRetries?: number | undefined;
}

/**
 * The one OpenAI SDK client every OpenAI-compatible call is made on. The
 * explicit host and nulls keep the SDK from reading `OPENAI_BASE_URL`,
 * `OPENAI_ORG_ID`, `OPENAI_PROJECT_ID` and `OPENAI_ADMIN_KEY`.
 */
export function createOpenAiClient(options: OpenAiClientOptions): OpenAI {
  const clientOptions: ClientOptions = {
    apiKey: options.apiKey,
    logLevel: SDK_LOG_LEVEL,
    baseURL: options.baseUrl,
    organization: null,
    project: null,
    adminAPIKey: null,
    fetchOptions: NO_REDIRECT_FETCH_OPTIONS,
    fetch: refuseLongRetryAfter(options.fetch),
  };

  if (options.defaultHeaders) {
    clientOptions.defaultHeaders = options.defaultHeaders;
  }
  if (options.maxRetries !== undefined) {
    clientOptions.maxRetries = options.maxRetries;
  }
  return new OpenAI(clientOptions);
}

/** Wrap the official SDK into the core's transport boundary. */
export function sdkTransport(
  client: OpenAI,
  overloadWaits?: OverloadWaits,
): OpenAiChatTransport {
  return {
    streamChat: async (body, { signal, log = () => {} }) =>
      rideOutOverload(
        async (resend) =>
          client.chat.completions.create(
            body,
            signal ? { ...resend, signal } : resend,
          ),
        { waits: overloadWaits, signal, log },
      ),
  };
}

/**
 * Construct the SDK client + core, then run the boot preflight. Returns
 * Result, a misconfigured instance refuses boot (unless baseUrl is set,
 * where probe failures become warnings).
 */
export async function createOpenAiCore(
  options: OpenAiAssemblyOptions,
): Promise<Result<OpenAiCompatibleCore, ConfigError>> {
  const client = createOpenAiClient({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl ?? DEFAULT_OPENAI_BASE_URL,
    defaultHeaders: options.defaultHeaders,
    fetch: options.fetch,
    maxRetries: options.maxRetries,
  });
  const log = options.log ?? (() => {});

  const probe = await modelPreflight(
    client,
    options.model,
    options.rejectedKeyAdvice ?? CHECK_KEY_VARIABLE_ADVICE,
  );
  if (!probe.ok) {
    if (options.baseUrl === undefined) {
      return probe;
    }
    // Escape hatch: self-hosted compatible servers may not implement
    // /models, boot proceeds, loudly. The URL is logged without userinfo,
    // query or fragment (any of which could carry credentials).
    log(
      `warning: ${options.provider} preflight against ${sanitizedOrigin(options.baseUrl)} failed (${probe.error.issues.join("; ")}) — continuing because baseUrl is set`,
    );
  }

  return {
    ok: true,
    value: new OpenAiCompatibleCore({
      transport: sdkTransport(client, options.overloadWaits),
      provider: options.provider,
      model: options.model,
      failureDir: options.failureDir,
    }),
  };
}

/** Origin + path only, no userinfo, query, or fragment. */
function sanitizedOrigin(baseUrl: string): string {
  try {
    const url = new URL(baseUrl);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "(unparseable baseUrl)";
  }
}

/**
 * `/models/{id}` as the startup check: 401 → bad key, 404 → bad model id, one
 * request for both. Messages carry status + model id only, never the key.
 */
async function modelPreflight(
  client: OpenAI,
  model: string,
  rejectedKeyAdvice: string,
): Promise<Result<undefined, ConfigError>> {
  try {
    await client.models.retrieve(model);
    return { ok: true, value: undefined };
  } catch (error) {
    const status =
      typeof error === "object" && error !== null
        ? Reflect.get(error, "status")
        : undefined;
    if (status === 401 || status === 403) {
      return configError(
        [`provider API key was rejected (401/403): ${rejectedKeyAdvice}`],
        { reason: ConfigErrorReasons.KEY_REJECTED },
      );
    }
    if (status === 404) {
      return configError([`model "${model}" not found on this provider`]);
    }
    // 429/5xx and network unreachability may clear on their own, tagged
    // transient so the compose worker's restart self-heal keeps applying.
    // 401/403/404 above are deterministic: retry can't fix them.
    if (typeof status === "number") {
      return configError(
        [`model preflight failed with status ${status} for "${model}"`],
        { transient: true },
      );
    }
    if (isRefusedRedirect(error)) {
      return configError([REFUSED_REDIRECT_MESSAGE]);
    }
    return configError(
      [`model preflight could not reach the provider (network/config error)`],
      { transient: true },
    );
  }
}
