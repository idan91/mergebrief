// One provider's rate limit, waited out in the worker. Without it a refused
// call fails its job, and a job has three attempts: more slots than the
// provider has streams for would turn a slow queue into failed briefs.
import { setTimeout as sleep } from "node:timers/promises";
import {
  GeneratorError,
  GeneratorErrorKinds,
  type Generator,
} from "generators";
import { isRateLimitResponse } from "generators/explanation";
import type { Logger } from "logging";
import { createMutex, raceAbort } from "./mutex";
import { HTTP_STATUS_TOO_MANY_REQUESTS } from "./task/generate/consts";

/** A provider that refuses every call is still sent one at a time. */
const MIN_OPEN_CALLS = 1;
const PAUSE_GROWTH = 2;
const NEVER_ABORTED = new AbortController().signal;

export interface RateLimitWaits {
  readonly firstPauseMs: number;
  readonly maxPauseMs: number;
  /**
   * How long a call bears refusals before it fails with its own last one,
   * and how long a limit is remembered once they stopped.
   */
  readonly giveUpMs: number;
  readonly pollMs: number;
}

const DEFAULT_WAITS: RateLimitWaits = {
  firstPauseMs: 5_000,
  maxPauseMs: 60_000,
  giveUpMs: 300_000,
  pollMs: 250,
};

/** The refusals since a call last got through. */
interface RefusalStreak {
  readonly since: number;
  readonly lastAt: number;
}

/** One call from its first wait to its answer, over every time it is sent. */
interface CallWait {
  readonly arrivedAt: number;
  refusal?: {
    readonly firstAt: number;
    readonly lastError: GeneratorError;
  };
}

export interface GatedCall<Output> {
  readonly label: string;
  readonly signal: AbortSignal;
  /** Asks the provider once; a refusal for its rate is an error `isRateLimitError` knows. */
  readonly send: () => Promise<Output>;
}

export interface RateLimitGate {
  run<Output>(call: GatedCall<Output>): Promise<Output>;
}

/** A spend limit is a 429 too, under its own kind: no wait clears it. */
function isRateLimitError(error: unknown): error is GeneratorError {
  if (
    !(error instanceof GeneratorError) ||
    error.kind !== GeneratorErrorKinds.PROVIDER_TRANSIENT
  ) {
    return false;
  }
  const { cause } = error;
  const status =
    typeof cause === "object" && cause !== null
      ? Reflect.get(cause, "status")
      : undefined;
  return status === HTTP_STATUS_TOO_MANY_REQUESTS;
}

/**
 * Sends every call straight through until the provider refuses one for its
 * rate. From then on no more calls are open than were answered beside the
 * refused one, every call waits out a pause, and the refused call is sent
 * again under the same job attempt. The limit grows by one after each round
 * of calls that got through. A call fails with the provider's refusal, as it
 * would with no gate, once refusals went on for `giveUpMs` since it arrived.
 * No call fails before it was sent once.
 */
export function createRateLimitGate(
  log: Pick<Logger, "warn">,
  waits: RateLimitWaits = DEFAULT_WAITS,
): RateLimitGate {
  const door = createMutex();
  let openCalls = 0;
  let openCallsLimit = Number.POSITIVE_INFINITY;
  let passedSinceRaise = 0;
  let pauseMs = waits.firstPauseMs;
  let pausedUntil = 0;
  let lastRefusedAt = 0;
  let streak: RefusalStreak | undefined;

  function hasGoneOnTooLong(refusedSince: number): boolean {
    return Date.now() - refusedSince >= waits.giveUpMs;
  }

  /** Refusals from before the call arrived used up none of its time. */
  function hasOutwaitedRefusals({ arrivedAt }: CallWait): boolean {
    if (!streak) {
      return false;
    }
    const refusedSince = Math.max(streak.since, arrivedAt);
    return hasGoneOnTooLong(refusedSince);
  }

  /** An open call may still show that the limit cleared, so its answer comes first. */
  function isDueToEnd(wait: CallWait): boolean {
    const isProviderIdle = openCalls === 0;
    return isProviderIdle && hasOutwaitedRefusals(wait);
  }

  function mustWait(): boolean {
    return openCalls >= openCallsLimit || Date.now() < pausedUntil;
  }

  /**
   * Calls enter in the order they came, so none is overtaken while it waits.
   * One whose time is up ends on its own refusal, or skips the pause when it
   * was never sent.
   */
  async function enter(signal: AbortSignal, wait: CallWait): Promise<void> {
    const leaveDoor = await door.lock(signal);
    try {
      if (Date.now() - lastRefusedAt >= waits.giveUpMs) {
        openCallsLimit = Number.POSITIVE_INFINITY;
      }
      while (mustWait() && !isDueToEnd(wait)) {
        await raceAbort(sleep(waits.pollMs), signal);
      }
      if (mustWait() && wait.refusal) {
        throw wait.refusal.lastError;
      }
      openCalls += 1;
    } finally {
      leaveDoor();
    }
  }

  async function pass<Output>(call: GatedCall<Output>): Promise<Output> {
    try {
      const output = await raceAbort(call.send(), call.signal);
      recordPass();
      return output;
    } finally {
      openCalls -= 1;
    }
  }

  function recordPass(): void {
    streak = undefined;
    pauseMs = waits.firstPauseMs;
    passedSinceRaise += 1;
    if (passedSinceRaise >= openCallsLimit) {
      openCallsLimit += 1;
      passedSinceRaise = 0;
    }
  }

  function recordRefusal(label: string): void {
    const now = Date.now();
    const isNewStreak = !streak || now - streak.lastAt >= waits.giveUpMs;
    const since = isNewStreak || !streak ? now : streak.since;
    streak = { since, lastAt: now };
    lastRefusedAt = now;
    openCallsLimit = Math.max(MIN_OPEN_CALLS, openCalls);
    passedSinceRaise = 0;
    // Calls refused together are one refusal, so they add one pause.
    if (now < pausedUntil) {
      return;
    }
    log.warn(
      "worker: the model provider's rate limit was hit; calls wait and are sent again",
      { label, openCallsLimit, pauseMs },
    );
    pausedUntil = now + pauseMs;
    pauseMs = Math.min(pauseMs * PAUSE_GROWTH, waits.maxPauseMs);
  }

  return {
    async run(call) {
      const wait: CallWait = { arrivedAt: Date.now() };
      for (;;) {
        await enter(call.signal, wait);
        try {
          return await pass(call);
        } catch (error) {
          if (!isRateLimitError(error)) {
            throw error;
          }
          recordRefusal(call.label);
          const firstAt = wait.refusal?.firstAt ?? Date.now();
          wait.refusal = { firstAt, lastError: error };
          if (hasGoneOnTooLong(firstAt) || hasOutwaitedRefusals(wait)) {
            throw error;
          }
        }
      }
    },
  };
}

/** One gate per Connection and model, the pair a provider limits. */
export interface RateLimitGates {
  /** The gate of the model calls, shared by all who send them. */
  forCalls(connectionId: string, model: string): RateLimitGate;
  /** The gate of the token counts, which a provider limits apart from the calls. */
  forCounts(connectionId: string, model: string): RateLimitGate;
}

export function createRateLimitGates(
  log: Pick<Logger, "warn">,
  waits: RateLimitWaits = DEFAULT_WAITS,
): RateLimitGates {
  const calls = new Map<string, RateLimitGate>();
  const counts = new Map<string, RateLimitGate>();

  function openIn(gates: Map<string, RateLimitGate>) {
    return (connectionId: string, model: string): RateLimitGate => {
      const key = `${connectionId}\n${model}`;
      const gate = gates.get(key) ?? createRateLimitGate(log, waits);
      gates.set(key, gate);
      return gate;
    };
  }

  return { forCalls: openIn(calls), forCounts: openIn(counts) };
}

/** Gates each provider request, so an answer already paid for is not asked for again when the one after it is refused. */
export function gateGenerator(
  generator: Generator,
  gate: RateLimitGate,
): Generator {
  return {
    origin: (effort) => generator.origin(effort),
    generate: (req) =>
      generator.generate({
        ...req,
        runRequest: (send) =>
          gate.run({
            label: req.label,
            signal: req.signal ?? NEVER_ABORTED,
            send: () => (req.runRequest ? req.runRequest(send) : send()),
          }),
      }),
  };
}

async function readRateRefusal(
  response: Response,
  signal: AbortSignal,
): Promise<GeneratorError | undefined> {
  if (!(await isRateLimitResponse(response, signal))) {
    return undefined;
  }
  const { status } = response;
  return new GeneratorError(
    GeneratorErrorKinds.PROVIDER_TRANSIENT,
    "the provider refused a request for its rate",
    { cause: { status } },
  );
}

/** A `fetch` that waits a rate limit out until its own signal aborts, and answers with the refusal once the gate gives up. */
export function gateFetch(
  fetch: typeof globalThis.fetch,
  gate: RateLimitGate,
  label: string,
): typeof globalThis.fetch {
  return async (input, init) => {
    const signal = init?.signal ?? NEVER_ABORTED;
    async function send(): Promise<Response> {
      const response = await fetch(input, init);
      const refusal = await readRateRefusal(response, signal);
      if (refusal) {
        throw refusal;
      }
      return response;
    }

    try {
      return await gate.run({ label, signal, send });
    } catch (error) {
      if (!isRateLimitError(error)) {
        throw error;
      }
      return new Response(null, { status: HTTP_STATUS_TOO_MANY_REQUESTS });
    }
  };
}

export interface GatedCheck<Output> {
  readonly label: string;
  readonly signal?: AbortSignal | undefined;
  readonly fetch: typeof globalThis.fetch;
  /** Asks the provider through the `fetch` it is handed, under a time limit of its own. */
  readonly check: (fetch: typeof globalThis.fetch) => Promise<Output>;
}

/**
 * Runs a check again for as long as its rate is refused, so the wait between
 * two tries uses up none of the check's own time limit. Nothing once the gate
 * gives up or the signal aborts.
 */
export async function gateCheck<Output>(
  gate: RateLimitGate,
  { label, signal = NEVER_ABORTED, fetch, check }: GatedCheck<Output>,
): Promise<Output | undefined> {
  async function send(): Promise<Output> {
    let refusal: GeneratorError | undefined;
    const output = await check(async (input, init) => {
      const response = await fetch(input, init);
      refusal = await readRateRefusal(response, signal);
      return response;
    });
    if (refusal) {
      throw refusal;
    }
    return output;
  }

  try {
    return await gate.run({ label, signal, send });
  } catch (error) {
    if (signal.aborted || isRateLimitError(error)) {
      return undefined;
    }
    throw error;
  }
}
