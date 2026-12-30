import { REJECTIONS } from "./response";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  type ExplanationAttempt,
  type ExplanationDispatch,
  type ExplanationFailureReason,
} from "./types";

interface RequestTiming {
  readonly fetch: typeof fetch;
  /** What is known so far of the attempt's last request. */
  readonly readDispatch: () => ExplanationDispatch;
  readonly end: () => void;
}

export function findLastSendAt({
  timeoutMs,
  window,
}: ExplanationAttempt): number {
  const waitEndsAt = Date.now() + timeoutMs;
  return window
    ? Math.min(waitEndsAt, window.endsAt - window.minMs)
    : waitEndsAt;
}

/**
 * Gives each request the attempt's whole time limit from when it is sent.
 * Waiting to send one, also after a refusal, has a limit of its own.
 */
export function startRequestTiming(
  request: ExplanationAttempt,
  fetch: typeof globalThis.fetch,
  signal: AbortSignal,
  stop: (reason: ExplanationFailureReason) => void,
): RequestTiming {
  const { timeoutMs, window, onSend } = request;
  const lastSendAt = findLastSendAt(request);
  let dispatch: ExplanationDispatch = ExplanationDispatches.NOT_SENT;
  let timer: NodeJS.Timeout | undefined;

  function limit(endsAt: number, reason: ExplanationFailureReason) {
    clearTimeout(timer);
    if (!signal.aborted) {
      const leftMs = Math.max(0, endsAt - Date.now());
      timer = setTimeout(() => stop(reason), leftMs);
    }
  }

  limit(lastSendAt, ExplanationFailureReasons.HTTP);
  return {
    async fetch(input, init) {
      const answerBy = Math.min(
        Date.now() + timeoutMs,
        window?.endsAt ?? Infinity,
      );
      limit(answerBy, ExplanationFailureReasons.TIMEOUT);
      dispatch = ExplanationDispatches.UNCERTAIN;
      onSend?.();
      const response = await fetch(input, init);
      if (REJECTIONS.has(response.status)) {
        dispatch = ExplanationDispatches.TERMINAL;
        limit(lastSendAt, ExplanationFailureReasons.HTTP);
      }
      return response;
    },
    readDispatch: () => dispatch,
    end: () => clearTimeout(timer),
  };
}
