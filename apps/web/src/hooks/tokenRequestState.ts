import { useEffect, useState, useSyncExternalStore } from "react";

import { useLatestRef } from "@web/hooks/useLatestRef";
import {
  canTokenizeChunks,
  hasWorkerAnswered,
} from "@web/utils/diffTokens/client";
import { PENDING_CEILING_MS } from "@web/utils/diffTokens/consts";
import { resolveGrammar } from "@web/utils/diffTokens/grammarMap";
import {
  ChunkTokenStatuses,
  TokenFailureReasons,
  type ChunkTokensHandle,
  type ChunkTokensResult,
  type ChunkTokensState,
  type GrammarName,
} from "@web/utils/diffTokens/types";
import { isChunkTokenizable } from "@web/utils/diffTokens/utils";

export interface TokenRequestInput {
  /** Identity of the reply; a new one re-requests and reads pending again. */
  requestKey: string;
  filePath: string;
  rowCount: number;
  /** The grammars the brief's budget admitted, from `planBriefGrammars`. */
  admitted: ReadonlySet<GrammarName>;
  /** Posts the request; read through a ref so an unmemoized caller is free. */
  startRequest: () => ChunkTokensHandle;
  /** False keeps the rows plain and posts nothing until the caller opts in. */
  enabled?: boolean;
}

/** The reply we hold, and the request it answered. */
interface SettledTokens {
  requestKey: string | undefined;
  state: ChunkTokensState;
}

/** Whether a request's rows stay hidden while its colour is on the way. */
interface RowHold {
  /** Undefined while the rows cannot colour. */
  requestKey: string | undefined;
  hidden: boolean;
}

/** How many times this request's grammar load has been retried. */
interface RequestRetry {
  requestKey: string | undefined;
  attempt: number;
}

/** A grammar chunk fetch can drop; one retry covers that without a loop. */
const GRAMMAR_LOAD_RETRIES = 1;
const GRAMMAR_LOAD_RETRY_MS = 300;
const PENDING_STATE: ChunkTokensState = { status: ChunkTokenStatuses.PENDING };
const ON_THE_WAY_STATE: ChunkTokensState = {
  status: ChunkTokenStatuses.ON_THE_WAY,
};
const PLAIN_STATE: ChunkTokensState = { status: ChunkTokenStatuses.PLAIN };
const NO_RETRY: RequestRetry = { requestKey: undefined, attempt: 0 };
const NOTHING_SETTLED: SettledTokens = {
  requestKey: undefined,
  state: PENDING_STATE,
};

/**
 * The cancel, key and availability logic both token hooks run. Whatever they
 * are colouring, the shape is the same: refuse before asking where the answer
 * is already known, hold one reply, and drop it the moment the key moves.
 */
export function useTokenRequestState(
  input: TokenRequestInput,
): ChunkTokensState {
  const enabled = input.enabled ?? true;
  const tokenizableInput =
    enabled &&
    isTokenizableInput(input.filePath, input.rowCount, input.admitted);
  // An input that cannot colour reads the server snapshot on the client too,
  // so hydration does not re-render every rowless card when the worker check
  // flips to true.
  const workerAvailable = useSyncExternalStore(
    subscribeToNothing,
    tokenizableInput ? canTokenizeChunks : readServerSnapshot,
    readServerSnapshot,
  );
  const tokenizable = tokenizableInput && workerAvailable;
  const { requestKey } = input;
  const [settled, setSettled] = useState<SettledTokens>(NOTHING_SETTLED);
  // The client does not cache a grammar-load failure so the next request can
  // retry; settling plain here would spend that chance without taking it.
  // Counted per request: a card the virtualizer reuses starts its retry fresh.
  const [retry, setRetry] = useState<RequestRetry>(NO_RETRY);
  const attempt = retry.requestKey === requestKey ? retry.attempt : 0;
  const heldKey = tokenizable ? requestKey : undefined;
  const [hold, setHold] = useState<RowHold>(() => startHold(heldKey));
  if (hold.requestKey !== heldKey) {
    setHold(startHold(heldKey));
  }
  const latestStart = useLatestRef(input.startRequest);

  useEffect(() => {
    if (!tokenizable) {
      return undefined;
    }

    let live = true;
    const handle = latestStart.current();
    const timer = setTimeout(() => {
      if (live) {
        setHold(endHold);
      }
    }, PENDING_CEILING_MS);
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    void handle.promise.then((result) => {
      clearTimeout(timer);
      if (!live) {
        return undefined;
      }
      if (isRetryableLoad(result) && attempt < GRAMMAR_LOAD_RETRIES) {
        retryTimer = setTimeout(
          () => setRetry({ requestKey, attempt: attempt + 1 }),
          GRAMMAR_LOAD_RETRY_MS,
        );

        return undefined;
      }
      setSettled({ requestKey, state: shapeState(result) });

      return undefined;
    });

    return () => {
      live = false;
      clearTimeout(timer);
      if (retryTimer !== undefined) {
        clearTimeout(retryTimer);
      }
      handle.cancel();
    };
  }, [
    attempt,
    requestKey,
    input.filePath,
    input.rowCount,
    tokenizable,
    latestStart,
  ]);

  if (!tokenizable) {
    return PLAIN_STATE;
  }
  if (settled.requestKey === requestKey) {
    return settled.state;
  }

  return hold.hidden ? PENDING_STATE : ON_THE_WAY_STATE;
}

// Decided once per request: rows already shown plain never blank when another
// chunk brings the worker's first answer.
function startHold(requestKey: string | undefined): RowHold {
  return { requestKey, hidden: hasWorkerAnswered() };
}

function endHold(hold: RowHold): RowHold {
  return hold.hidden ? { ...hold, hidden: false } : hold;
}

function isTokenizableInput(
  filePath: string,
  rowCount: number,
  admitted: ReadonlySet<GrammarName>,
): boolean {
  const grammar = resolveGrammar(filePath);
  if (grammar === undefined) {
    return false;
  }

  return isChunkTokenizable(rowCount) && admitted.has(grammar);
}

function isRetryableLoad(result: ChunkTokensResult): boolean {
  return (
    result.status === ChunkTokenStatuses.FAILED &&
    result.reason === TokenFailureReasons.GRAMMAR_LOAD
  );
}

function shapeState(result: ChunkTokensResult): ChunkTokensState {
  if (result.status === ChunkTokenStatuses.READY) {
    return result;
  }

  return PLAIN_STATE;
}

// The worker's availability never changes under React, so there is nothing to
// subscribe to; the server snapshot is false so hydration paints plain and the
// first client re-render moves into pending on its own.
function subscribeToNothing(): () => void {
  return () => undefined;
}

function readServerSnapshot(): boolean {
  return false;
}
