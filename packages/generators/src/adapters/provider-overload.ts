import { once } from "node:events";
import type { Logger } from "../contract/generator";

const HTTP_SERVICE_UNAVAILABLE = 503;
/** Anthropic's status for an overloaded API. */
const HTTP_OVERLOADED = 529;
/**
 * A 429 is not here: a rate limit is shared by every open call, so one call
 * resending on its own only adds to it.
 */
const OVERLOADED_STATUSES: ReadonlySet<unknown> = new Set([
  HTTP_SERVICE_UNAVAILABLE,
  HTTP_OVERLOADED,
]);
const CONNECTION_REFUSED_CODE = "ECONNREFUSED";
/** An SDK connection error wraps fetch's error, which wraps the socket's. */
const CAUSE_CHAIN_MAX_DEPTH = 4;

const MS_PER_SECOND = 1000;
const PAUSE_GROWTH = 2;
const PAUSE_JITTER = 0.25;

export interface OverloadWaits {
  readonly firstPauseMs: number;
  readonly maxPauseMs: number;
  /** How long after the first refusal a call may still be sent again. */
  readonly giveUpMs: number;
}

/** Under the worker's claim lease, and long enough that its three attempts outlast a minute of overload. */
export const GENERATION_OVERLOAD_WAITS: OverloadWaits = {
  firstPauseMs: 2_000,
  maxPauseMs: 8_000,
  giveUpMs: 40_000,
};

/** What a send passes to its SDK call; empty on the first, which keeps the SDK's own retries. */
export interface ResendOptions {
  readonly maxRetries?: number;
}

/**
 * A resend gets no SDK retries: the SDK also retries a timeout, whose request
 * the provider may have billed, and those tries must not multiply.
 */
const RESEND_OPTIONS: ResendOptions = { maxRetries: 0 };

export interface RideOutOptions {
  /** Absent sends once and leaves every failure to the caller. */
  readonly waits: OverloadWaits | undefined;
  readonly signal: AbortSignal | undefined;
  readonly log: Logger;
}

function readField(value: unknown, field: string): unknown {
  return typeof value === "object" && value !== null
    ? Reflect.get(value, field)
    : undefined;
}

function isConnectionRefused(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < CAUSE_CHAIN_MAX_DEPTH; depth += 1) {
    if (readField(current, "code") === CONNECTION_REFUSED_CODE) {
      return true;
    }
    current = readField(current, "cause");
  }
  return false;
}

function readHeader(error: unknown, name: string): string {
  const headers = readField(error, "headers");
  return headers instanceof Headers ? (headers.get(name) ?? "") : "";
}

/** The provider turned the request away before any work on it, so it billed nothing. */
function isUnbilledRefusal(error: unknown): boolean {
  if (isConnectionRefused(error)) {
    return true;
  }
  return (
    OVERLOADED_STATUSES.has(readField(error, "status")) &&
    readHeader(error, "x-should-retry") !== "false"
  );
}

/** The wait the refusal asks for, read as both SDKs read it: milliseconds, then seconds or a date. */
function readAskedPauseMs(error: unknown): number {
  const askedMs = Number.parseFloat(readHeader(error, "retry-after-ms"));
  if (askedMs > 0) {
    return askedMs;
  }
  const asked = readHeader(error, "retry-after");
  const askedSeconds = Number.parseFloat(asked);
  const pauseMs = Number.isNaN(askedSeconds)
    ? Date.parse(asked) - Date.now()
    : askedSeconds * MS_PER_SECOND;
  return Number.isNaN(pauseMs) ? 0 : pauseMs;
}

/** An SDK sleeping before its own retry does not hear an abort, so a cancelled call must not wait for it. */
async function raceAbort<Value>(
  work: Promise<Value>,
  signal: AbortSignal | undefined,
): Promise<Value> {
  if (signal === undefined) {
    return work;
  }

  const settled = new AbortController();
  const aborted = once(signal, "abort", { signal: settled.signal });
  const rejected = aborted.then((): never => {
    throw signal.reason;
  });
  try {
    return await Promise.race([work, rejected]);
  } finally {
    settled.abort();
  }
}

async function pause(ms: number, signal?: AbortSignal): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await raceAbort(elapsed, signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends a request again for as long as the provider turns it away unbilled,
 * until `giveUpMs` would pass; then the last refusal is the caller's. Any
 * other failure is the caller's at once.
 */
export async function rideOutOverload<Value>(
  send: (options: ResendOptions) => Promise<Value>,
  { waits, signal, log }: RideOutOptions,
): Promise<Value> {
  if (waits === undefined) {
    return send({});
  }

  let sendOptions: ResendOptions = {};
  let backoffMs = waits.firstPauseMs;
  let giveUpAt: number | undefined;
  for (;;) {
    try {
      return await raceAbort(send(sendOptions), signal);
    } catch (error) {
      if (signal?.aborted || !isUnbilledRefusal(error)) {
        throw error;
      }
      giveUpAt ??= Date.now() + waits.giveUpMs;
      const jitteredMs = backoffMs * (1 - Math.random() * PAUSE_JITTER);
      const pauseMs = Math.max(jitteredMs, readAskedPauseMs(error));
      if (Date.now() + pauseMs > giveUpAt) {
        throw error;
      }
      const pauseSeconds = Math.round(pauseMs / MS_PER_SECOND);
      log(`provider overloaded, sending again in ${pauseSeconds}s`);
      await pause(pauseMs, signal);
    }
    sendOptions = RESEND_OPTIONS;
    backoffMs = Math.min(backoffMs * PAUSE_GROWTH, waits.maxPauseMs);
  }
}
