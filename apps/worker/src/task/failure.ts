// Failure classification for the generate task: a thrown error becomes the
// typed `GenerationFailure` the projection stores. Order is contractual:
// an explicit throw-site stamp wins, then the generator's own taxonomy,
// then transport probes, then `unknown{detail}`. A probe never overrides a
// stamp.
import { GeneratorError, GeneratorErrorKinds } from "generators";
import type { GenerationFailure } from "persistence";
import { GenerationFailureCodes } from "types/generations";
import { OutputSecretError } from "./generate/logic/output-secret";

interface JobErrorOptions {
  readonly cause?: unknown;
  readonly failure?: GenerationFailure;
}

/**
 * A failure that retrying cannot fix (missing PR, unrenderable diff,
 * deterministic generation failure). Marked `failed` on the projection but
 * NOT rethrown to graphile: a retry would only burn spend.
 */
export class PermanentJobError extends Error {
  readonly failure?: GenerationFailure;

  constructor(message: string, options?: JobErrorOptions) {
    super(
      message,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "PermanentJobError";
    if (options?.failure !== undefined) {
      this.failure = options.failure;
    }
  }
}

/**
 * The transient sibling: rethrown so graphile owns retry/backoff, while the
 * stamp still reaches the projection through `classifyFailure`.
 */
export class TransientJobError extends Error {
  readonly failure?: GenerationFailure;

  constructor(message: string, options?: JobErrorOptions) {
    super(
      message,
      options?.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "TransientJobError";
    if (options?.failure !== undefined) {
      this.failure = options.failure;
    }
  }
}

/** The HTTP status an SDK or transport error carries, when it carries one. */
export function readErrorStatus(error: unknown): unknown {
  return typeof error === "object" && error !== null
    ? Reflect.get(error, "status")
    : undefined;
}

function transientFailure(cause: unknown): GenerationFailure {
  const status = readErrorStatus(cause);
  if (status === 429) {
    return { code: GenerationFailureCodes.PROVIDER_RATE_LIMIT };
  }
  if (status === 408) {
    return { code: GenerationFailureCodes.PROVIDER_TIMEOUT };
  }
  return { code: GenerationFailureCodes.PROVIDER_UNAVAILABLE };
}

function getErrorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function classifyFailure(error: unknown): GenerationFailure {
  const stamped =
    error instanceof PermanentJobError || error instanceof TransientJobError;
  if (stamped && error.failure !== undefined) {
    return error.failure;
  }
  // The generator boundary wraps its original throw as `cause`; classify
  // the real failure, not the wrapper's message.
  const unwrapped = stamped && error.cause !== undefined ? error.cause : error;

  if (unwrapped instanceof OutputSecretError) {
    return { code: GenerationFailureCodes.OUTPUT_SECRET };
  }

  if (unwrapped instanceof GeneratorError) {
    switch (unwrapped.kind) {
      case GeneratorErrorKinds.AUTH:
        return { code: GenerationFailureCodes.PROVIDER_AUTH };
      case GeneratorErrorKinds.PROVIDER_TRANSIENT:
        // Adapters fold 408/429/5xx into one kind and keep the status on a
        // sanitized cause, so recover the rate-limit/timeout distinction.
        return transientFailure(unwrapped.cause);
      case GeneratorErrorKinds.TIMEOUT:
        return { code: GenerationFailureCodes.PROVIDER_TIMEOUT };
      case GeneratorErrorKinds.SCHEMA_FLOOR:
        return { code: GenerationFailureCodes.OUTPUT_INVALID };
      case GeneratorErrorKinds.REFUSAL:
        return { code: GenerationFailureCodes.PROVIDER_REFUSAL };
      case GeneratorErrorKinds.OUTPUT_CUT:
        return { code: GenerationFailureCodes.OUTPUT_CUT };
      case GeneratorErrorKinds.PROVIDER_SPEND_LIMIT:
        return { code: GenerationFailureCodes.PROVIDER_SPEND_LIMIT };
      case GeneratorErrorKinds.CONFIG:
      case GeneratorErrorKinds.CLI_MISSING:
        // Config absorbs cli-missing: both are operator-fixable setup.
        return {
          code: GenerationFailureCodes.GENERATION_CONFIG,
          params: { detail: unwrapped.message },
        };
      case GeneratorErrorKinds.OPAQUE:
        return {
          code: GenerationFailureCodes.UNKNOWN,
          params: { detail: unwrapped.message },
        };
    }
  }
  const status = readErrorStatus(unwrapped);
  if (typeof status === "number") {
    if (status === 429) {
      return { code: GenerationFailureCodes.PROVIDER_RATE_LIMIT };
    }
    if (status === 408) {
      return { code: GenerationFailureCodes.PROVIDER_TIMEOUT };
    }
    if (status === 401 || status === 403) {
      return { code: GenerationFailureCodes.PROVIDER_AUTH };
    }
    if (status >= 500) {
      return { code: GenerationFailureCodes.PROVIDER_UNAVAILABLE };
    }
  }
  return {
    code: GenerationFailureCodes.UNKNOWN,
    params: { detail: getErrorDetail(unwrapped) },
  };
}
