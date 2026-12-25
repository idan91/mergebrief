// One provider's rate limit, waited out in the worker. Without it a refused
// call fails its job, and a job has three attempts: more slots than the
// provider has streams for would turn a slow queue into failed briefs.
import { setTimeout as sleep } from "node:timers/promises";
import {
  GeneratorError,
  GeneratorErrorKinds,
  type GenerateRequest,
  type Generator,
} from "generators";
import type { Logger } from "logging";
import type { z } from "zod/v4";
import { createMutex, raceAbort } from "./mutex";
import { HTTP_STATUS_TOO_MANY_REQUESTS } from "./task/generate/consts";

/** A provider that refuses every call is still sent one at a time. */
const MIN_OPEN_CALLS = 1;
const PAUSE_GROWTH = 2;
const NEVER_ABORTED = new AbortController().signal;

export interface RateLimitWaits {
  readonly firstPauseMs: number;
  readonly maxPauseMs: number;
  /** How long refusals may go on before a call fails with the last one. */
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
  readonly lastError: GeneratorError;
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
 * would with no gate, once refusals went on for `giveUpMs`.
 */
export function createRateLimitGate(
  generator: Generator,
  log: Pick<Logger, "warn">,
  waits: RateLimitWaits = DEFAULT_WAITS,
): Generator {
  const door = createMutex();
  let openCalls = 0;
  let openCallsLimit = Number.POSITIVE_INFINITY;
  let passedSinceRaise = 0;
  let pauseMs = waits.firstPauseMs;
  let pausedUntil = 0;
  let streak: RefusalStreak | undefined;

  function hasGoneOnTooLong(refusedSince: number): boolean {
    return Date.now() - refusedSince >= waits.giveUpMs;
  }

  function mustWait(): boolean {
    return openCalls >= openCallsLimit || Date.now() < pausedUntil;
  }

  /** Calls enter in the order they came, so none is overtaken while it waits. */
  async function enter(signal: AbortSignal): Promise<void> {
    const leaveDoor = await door.lock(signal);
    try {
      while (mustWait()) {
        const isProviderIdle = openCalls === 0;
        if (isProviderIdle && streak && hasGoneOnTooLong(streak.since)) {
          throw streak.lastError;
        }
        await raceAbort(sleep(waits.pollMs), signal);
      }
      openCalls += 1;
    } finally {
      leaveDoor();
    }
  }

  async function send<S extends z.ZodType>(
    req: GenerateRequest<S>,
    signal: AbortSignal,
  ): Promise<z.infer<S>> {
    try {
      const output = await raceAbort(generator.generate(req), signal);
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

  function recordRefusal(error: GeneratorError, label: string): RefusalStreak {
    const now = Date.now();
    const isNewStreak = !streak || now - streak.lastAt >= waits.giveUpMs;
    const since = isNewStreak || !streak ? now : streak.since;
    streak = { since, lastAt: now, lastError: error };
    openCallsLimit = Math.max(MIN_OPEN_CALLS, openCalls);
    passedSinceRaise = 0;
    // Calls refused together are one refusal, so they add one pause.
    if (now < pausedUntil) {
      return streak;
    }
    log.warn(
      "worker: the model provider's rate limit was hit; calls wait and are sent again",
      { label, openCallsLimit, pauseMs },
    );
    pausedUntil = now + pauseMs;
    pauseMs = Math.min(pauseMs * PAUSE_GROWTH, waits.maxPauseMs);
    return streak;
  }

  return {
    origin: (effort) => generator.origin(effort),
    async generate(req) {
      const signal = req.signal ?? NEVER_ABORTED;
      let refusedSince: number | undefined;
      for (;;) {
        await enter(signal);
        try {
          return await send(req, signal);
        } catch (error) {
          if (!isRateLimitError(error)) {
            throw error;
          }
          const { since } = recordRefusal(error, req.label);
          refusedSince ??= Date.now();
          if (hasGoneOnTooLong(Math.min(since, refusedSince))) {
            throw error;
          }
        }
      }
    },
  };
}
